import { NextResponse } from "next/server";

import {
  CUSTOM_LOTTERY_GAME_ID,
  getPresetLotteryGame,
  validateCustomPools,
  type LotteryGenerationResult,
  type LotteryPoolRule,
  type LotteryResultPool,
} from "@/lib/lottery-games";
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
      poolIndex?: number;
      expectedCount?: number;
      receivedCount?: number;
    };

function normalizePoolName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

function validateGeneratedResult(
  generated: Record<string, unknown>,
  poolRules: readonly LotteryPoolRule[],
): GeneratedResultValidation {
  const generatedPools = generated.pools;
  const reading = generated.reading;

  if (!Array.isArray(generatedPools)) {
    return { ok: false, issue: "pools-not-array" };
  }

  if (generatedPools.length !== poolRules.length) {
    return {
      ok: false,
      issue: "pool-count",
      expectedCount: poolRules.length,
      receivedCount: generatedPools.length,
    };
  }

  if (
    typeof reading !== "string" ||
    !reading.trim() ||
    reading.length > 1000
  ) {
    return { ok: false, issue: "reading" };
  }

  const validatedPools: LotteryResultPool[] = [];

  for (const [poolIndex, rule] of poolRules.entries()) {
    const rawPool = generatedPools[poolIndex];

    if (!rawPool || typeof rawPool !== "object" || Array.isArray(rawPool)) {
      return { ok: false, issue: "pool-object", poolIndex };
    }

    const generatedPool = rawPool as Record<string, unknown>;
    const poolName = generatedPool.name;
    const numbers = generatedPool.numbers;

    if (
      typeof poolName !== "string" ||
      normalizePoolName(poolName) !== normalizePoolName(rule.name)
    ) {
      return { ok: false, issue: "pool-name", poolIndex };
    }

    if (!Array.isArray(numbers)) {
      return { ok: false, issue: "numbers-not-array", poolIndex };
    }

    if (numbers.length !== rule.quantity) {
      return {
        ok: false,
        issue: "number-count",
        poolIndex,
        expectedCount: rule.quantity,
        receivedCount: numbers.length,
      };
    }

    if (!numbers.every((number) => typeof number === "number" && Number.isInteger(number))) {
      return { ok: false, issue: "non-integer", poolIndex };
    }

    const integerNumbers = numbers as number[];

    if (
      !integerNumbers.every((number) =>
        isIntegerInRange(number, rule.min, rule.max),
      )
    ) {
      return { ok: false, issue: "out-of-range", poolIndex };
    }

    if (new Set(integerNumbers).size !== rule.quantity) {
      return { ok: false, issue: "duplicate", poolIndex };
    }

    validatedPools.push({
      name: rule.name,
      numbers: [...integerNumbers].sort((a, b) => a - b),
    });
  }

  return {
    ok: true,
    result: { pools: validatedPools, reading: reading.trim() },
  };
}

function buildOllamaResponseSchema(poolRules: readonly LotteryPoolRule[]) {
  return {
    type: "object",
    properties: {
      pools: {
        type: "array",
        minItems: poolRules.length,
        maxItems: poolRules.length,
        items: {
          oneOf: poolRules.map((pool) => ({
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
          })),
        },
      },
      reading: { type: "string", minLength: 1, maxLength: 1000 },
    },
    required: ["pools", "reading"],
    additionalProperties: false,
  };
}

function invalidOllamaResult(
  gameId: string,
  validation: Omit<Extract<GeneratedResultValidation, { ok: false }>, "ok">,
) {
  console.error("Ollama result validation failed:", {
    gameId,
    ...validation,
  });

  return NextResponse.json(
    {
      error:
        "The local Ollama model returned a result that did not match the selected lottery rules. Please try again.",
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
  const gameId = readText(input.gameId, 50);

  if (!firstName || !lastName || !dateOfBirth || !birthCountry || !gameId) {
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

  let gameName: string;
  let poolRules: readonly LotteryPoolRule[];

  if (gameId === CUSTOM_LOTTERY_GAME_ID) {
    const customPoolValidation = validateCustomPools(input.customPools);

    if (!customPoolValidation.ok) {
      return NextResponse.json(
        { error: customPoolValidation.error },
        { status: 400 },
      );
    }

    gameName = "Custom format";
    poolRules = customPoolValidation.pools;
  } else {
    const presetGame = getPresetLotteryGame(gameId);

    if (!presetGame) {
      return NextResponse.json(
        { error: "Choose a valid lottery game." },
        { status: 400 },
      );
    }

    gameName = presetGame.name;
    poolRules = presetGame.pools;
  }

  const userDetails = {
    firstName,
    lastName,
    countryOfBirth: birthCountry,
    westernZodiac: `${zodiacCalculation.western.name} ${zodiacCalculation.western.symbol}`,
    chineseZodiac: `${zodiacCalculation.chinese.name} ${zodiacCalculation.chinese.symbol}`,
    lotteryGame: gameName,
  };

  const responseExample = {
    pools: poolRules.map((pool) => ({
      name: pool.name,
      numbers: Array.from(
        { length: pool.quantity },
        (_, index) => pool.min + index,
      ),
    })),
    reading: "A short personal reading.",
  };
  const poolRequirements = poolRules
    .map(
      (pool, index) =>
        `${index + 1}. ${JSON.stringify(pool.name)}: exactly ${pool.quantity} unique integers from ${pool.min} to ${pool.max}.`,
    )
    .join("\n");
  const responseSchema = buildOllamaResponseSchema(poolRules);

  const systemPrompt = `
Create one astrology-inspired lottery suggestion for creative entertainment only. Astrology does not predict results or improve the odds.

Return exactly one JSON object with this structure:
${JSON.stringify(responseExample)}

Use exactly these pools in this order and copy each quoted name exactly:
${poolRequirements}

Use integer JSON numbers, sort each pool, and never repeat a number within one pool. A number may appear in different pools. Keep the reading warm and brief, consider both zodiac systems, and do not mention the person's full name or date of birth. Output no Markdown or text outside the JSON object.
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
      return invalidOllamaResult(gameId, { issue: "invalid-json" });
    }

    const validation = validateGeneratedResult(generated, poolRules);

    if (!validation.ok) {
      return invalidOllamaResult(gameId, validation);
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
