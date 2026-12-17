import { NextResponse } from "next/server";

import {
  validatePoolSetup,
  type LotteryGenerationResult,
  type LotteryPoolSettings,
  type LotteryPoolSetup,
  type LotteryResultPool,
} from "@/lib/lottery-pools";
import { calculateZodiacSigns } from "@/lib/zodiac";

function readText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function isIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

function parseJsonContent(content: unknown): Record<string, unknown> | null {
  if (content && typeof content === "object" && !Array.isArray(content)) {
    return content as Record<string, unknown>;
  }

  if (typeof content !== "string") {
    return null;
  }

  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) {
    return null;
  }

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const candidates = [
    cleaned,
    ...(firstBrace >= 0 && lastBrace > firstBrace
      ? [cleaned.slice(firstBrace, lastBrace + 1)]
      : []),
  ];

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);

      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try the next candidate when the model surrounds JSON with extra text.
    }
  }

  return null;
}

type GeneratedResultValidation =
  | { ok: true; result: LotteryGenerationResult }
  | {
      ok: false;
      issue: string;
      pool?: "pool1" | "pool2";
      expectedCount?: number;
      receivedCount?: number;
    };

type GeneratedPoolValidation =
  | { ok: true; pool: LotteryResultPool }
  | Exclude<GeneratedResultValidation, { ok: true }>;

function normalizePoolName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

function validateGeneratedPool(
  value: unknown,
  rule: LotteryPoolSettings,
  pool: "pool1" | "pool2",
): GeneratedPoolValidation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, issue: "pool-object", pool };
  }

  const generatedPool = value as Record<string, unknown>;
  const poolName = generatedPool.name;
  const numbers = generatedPool.numbers;

  if (
    typeof poolName !== "string" ||
    normalizePoolName(poolName) !== normalizePoolName(rule.name)
  ) {
    return { ok: false, issue: "pool-name", pool };
  }

  if (!Array.isArray(numbers)) {
    return { ok: false, issue: "numbers-not-array", pool };
  }

  if (numbers.length !== rule.quantity) {
    return {
      ok: false,
      issue: "number-count",
      pool,
      expectedCount: rule.quantity,
      receivedCount: numbers.length,
    };
  }

  if (
    !numbers.every(
      (number) => typeof number === "number" && Number.isInteger(number),
    )
  ) {
    return { ok: false, issue: "non-integer", pool };
  }

  const integerNumbers = numbers as number[];

  if (
    !integerNumbers.every((number) =>
      isIntegerInRange(number, rule.min, rule.max),
    )
  ) {
    return { ok: false, issue: "out-of-range", pool };
  }

  if (new Set(integerNumbers).size !== rule.quantity) {
    return { ok: false, issue: "duplicate", pool };
  }

  return {
    ok: true,
    pool: {
      name: rule.name,
      numbers: [...integerNumbers].sort((a, b) => a - b),
    },
  };
}

function validateGeneratedResult(
  generated: Record<string, unknown>,
  setup: LotteryPoolSetup,
): GeneratedResultValidation {
  const reading = generated.reading;

  if (
    typeof reading !== "string" ||
    !reading.trim() ||
    reading.length > 1000
  ) {
    return { ok: false, issue: "reading" };
  }

  const pool1Validation = validateGeneratedPool(
    generated.pool1,
    setup.pool1,
    "pool1",
  );

  if (!pool1Validation.ok) {
    return pool1Validation;
  }

  if (setup.pool2 === null) {
    if (generated.pool2 !== null) {
      return { ok: false, issue: "pool2-not-null", pool: "pool2" };
    }

    return {
      ok: true,
      result: {
        pool1: pool1Validation.pool,
        pool2: null,
        reading: reading.trim(),
      },
    };
  }

  const pool2Validation = validateGeneratedPool(
    generated.pool2,
    setup.pool2,
    "pool2",
  );

  if (!pool2Validation.ok) {
    return pool2Validation;
  }

  return {
    ok: true,
    result: {
      pool1: pool1Validation.pool,
      pool2: pool2Validation.pool,
      reading: reading.trim(),
    },
  };
}

function buildPoolSchema(pool: LotteryPoolSettings) {
  return {
    type: "object",
    properties: {
      name: { type: "string", enum: [pool.name] },
      numbers: {
        type: "array",
        minItems: pool.quantity,
        maxItems: pool.quantity,
        uniqueItems: true,
        items: {
          type: "integer",
          minimum: pool.min,
          maximum: pool.max,
        },
      },
    },
    required: ["name", "numbers"],
    additionalProperties: false,
  };
}

function buildOllamaResponseSchema(setup: LotteryPoolSetup) {
  return {
    type: "object",
    properties: {
      pool1: buildPoolSchema(setup.pool1),
      pool2: setup.pool2 ? buildPoolSchema(setup.pool2) : { type: "null" },
      reading: { type: "string", minLength: 1, maxLength: 1000 },
    },
    required: ["pool1", "pool2", "reading"],
    additionalProperties: false,
  };
}

function invalidOllamaResult(
  pool2Enabled: boolean,
  validation: Omit<Extract<GeneratedResultValidation, { ok: false }>, "ok">,
) {
  console.error("Ollama result validation failed:", {
    pool2Enabled,
    ...validation,
  });

  return NextResponse.json(
    {
      error:
        "The local Ollama model returned a result that did not match the selected pool settings. Please try again.",
    },
    { status: 502 },
  );
}

export async function POST(request: Request) {
  const apiKey = process.env.OLLAMA_API_KEY?.trim();
  const model = process.env.OLLAMA_MODEL?.trim();
  const baseUrl =
    process.env.OLLAMA_BASE_URL?.trim().replace(/\/$/, "") ||
    "https://ollama.com";

  if (!model) {
    return NextResponse.json(
      { error: "Ollama is not configured. Check your .env.local file." },
      { status: 500 },
    );
  }

  const body = await request.json().catch(() => null);

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const input = body as Record<string, unknown>;

  const firstName = readText(input.firstName, 80);
  const lastName = readText(input.lastName, 80);
  const dateOfBirth = readText(input.dateOfBirth, 20);
  const birthCountry = readText(input.birthCountry, 100);

  if (!firstName || !lastName || !dateOfBirth || !birthCountry) {
    return NextResponse.json(
      { error: "Please complete all required fields." },
      { status: 400 },
    );
  }

  const zodiacCalculation = calculateZodiacSigns(dateOfBirth);

  if (!zodiacCalculation.ok) {
    return NextResponse.json(
      { error: zodiacCalculation.error },
      {
        status:
          zodiacCalculation.code === "calendar-unavailable" ? 500 : 400,
      },
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  if (dateOfBirth > today) {
    return NextResponse.json(
      { error: "Date of birth cannot be in the future." },
      { status: 400 },
    );
  }

  const poolSetupValidation = validatePoolSetup({
    pool1: input.pool1,
    pool2: input.pool2,
  });

  if (!poolSetupValidation.ok) {
    return NextResponse.json(
      { error: poolSetupValidation.error },
      { status: 400 },
    );
  }

  const poolSetup = poolSetupValidation.setup;

  const userDetails = {
    firstName,
    lastName,
    countryOfBirth: birthCountry,
    westernZodiac: `${zodiacCalculation.western.name} ${zodiacCalculation.western.symbol}`,
    chineseZodiac: `${zodiacCalculation.chinese.name} ${zodiacCalculation.chinese.symbol}`,
  };

  const exampleNumbers = (pool: LotteryPoolSettings) =>
    Array.from({ length: pool.quantity }, (_, index) => pool.min + index);
  const responseExample = {
    pool1: {
      name: poolSetup.pool1.name,
      numbers: exampleNumbers(poolSetup.pool1),
    },
    pool2: poolSetup.pool2
      ? {
          name: poolSetup.pool2.name,
          numbers: exampleNumbers(poolSetup.pool2),
        }
      : null,
    reading: "A short personal reading.",
  };
  const pool2Requirement = poolSetup.pool2
    ? `Pool 2 must be named ${JSON.stringify(poolSetup.pool2.name)} and contain exactly ${poolSetup.pool2.quantity} unique integers from ${poolSetup.pool2.min} to ${poolSetup.pool2.max}.`
    : "Pool 2 is disabled, so pool2 must be null.";
  const responseSchema = buildOllamaResponseSchema(poolSetup);

  const systemPrompt = `
Create one astrology-inspired lottery suggestion for creative entertainment only. Astrology does not predict results or improve the odds.

Return exactly one JSON object with this structure:
${JSON.stringify(responseExample)}

Pool 1 must be named ${JSON.stringify(poolSetup.pool1.name)} and contain exactly ${poolSetup.pool1.quantity} unique integers from ${poolSetup.pool1.min} to ${poolSetup.pool1.max}.
${pool2Requirement}

Use integer JSON numbers, sort each enabled pool, and never repeat a number within one pool. Numbers may overlap between Pool 1 and Pool 2. Copy each pool name exactly. Keep the reading warm and brief, consider both zodiac systems, and do not mention the person's full name or date of birth. Output no Markdown or text outside the JSON object.
`;

  try {
    const ollamaResponse = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        stream: false,
        format: responseSchema,
        options: { temperature: 0.3 },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Create a number reading from these details:\n${JSON.stringify(userDetails)}`,
          },
        ],
      }),
    });

    if (!ollamaResponse.ok) {
      console.error("Ollama API error:", {
        status: ollamaResponse.status,
        model,
      });

      return NextResponse.json(
        {
          error: `The local Ollama request failed (HTTP ${ollamaResponse.status}). Check that ${model} is available and try again.`,
        },
        { status: 502 },
      );
    }

    const ollamaData = (await ollamaResponse.json()) as {
      message?: { content?: unknown };
    };

    const generated = parseJsonContent(ollamaData.message?.content);

    if (!generated) {
      return invalidOllamaResult(poolSetup.pool2 !== null, {
        issue: "invalid-json",
      });
    }

    const validation = validateGeneratedResult(generated, poolSetup);

    if (!validation.ok) {
      return invalidOllamaResult(poolSetup.pool2 !== null, validation);
    }

    return NextResponse.json(validation.result);
  } catch (caughtError) {
    console.error("Local Ollama connection failed:", {
      errorType:
        caughtError instanceof Error ? caughtError.name : "UnknownError",
      model,
    });

    return NextResponse.json(
      {
        error: `Could not connect to local Ollama or read the ${model} response.`,
      },
      { status: 502 },
    );
  }
}
