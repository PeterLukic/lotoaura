export type LotteryPoolSettings = {
  name: string;
  quantity: number;
  min: number;
  max: number;
};

export type LotteryPoolSetup = {
  pool1: LotteryPoolSettings;
  pool2: LotteryPoolSettings | null;
};

export type LotteryResultPool = {
  name: string;
  numbers: number[];
};

export type LotteryGenerationResult = {
  pool1: LotteryResultPool;
  pool2: LotteryResultPool | null;
  reading: string;
};

export const POOL_LIMITS = {
  maxLabelLength: 40,
  minNumber: 0,
  maxNumber: 99,
} as const;

type PoolSettingsValidation =
  | { ok: true; pool: LotteryPoolSettings }
  | { ok: false; error: string };

export type PoolSetupValidation =
  | { ok: true; setup: LotteryPoolSetup }
  | { ok: false; error: string };

function isResultPool(value: unknown): value is LotteryResultPool {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const pool = value as Record<string, unknown>;

  return (
    typeof pool.name === "string" &&
    pool.name.trim().length > 0 &&
    Array.isArray(pool.numbers) &&
    pool.numbers.every(
      (number) => typeof number === "number" && Number.isInteger(number),
    )
  );
}

export function isLotteryGenerationResult(
  value: unknown,
): value is LotteryGenerationResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const result = value as Record<string, unknown>;

  return (
    isResultPool(result.pool1) &&
    (result.pool2 === null || isResultPool(result.pool2)) &&
    typeof result.reading === "string" &&
    result.reading.trim().length > 0
  );
}

function validatePoolSettings(
  value: unknown,
  poolLabel: "Pool 1" | "Pool 2",
): PoolSettingsValidation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: `${poolLabel} settings are invalid.` };
  }

  const input = value as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const quantity = input.quantity;
  const min = input.min;
  const max = input.max;

  if (
    !name ||
    name.length > POOL_LIMITS.maxLabelLength ||
    !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} '&()+.,:/#-]*$/u.test(name)
  ) {
    return {
      ok: false,
      error: `${poolLabel} needs a label using letters, numbers, spaces, or simple punctuation.`,
    };
  }

  if (
    typeof min !== "number" ||
    !Number.isInteger(min) ||
    typeof max !== "number" ||
    !Number.isInteger(max) ||
    min < POOL_LIMITS.minNumber ||
    max > POOL_LIMITS.maxNumber ||
    min > max
  ) {
    return {
      ok: false,
      error: `${poolLabel} needs an integer range from ${POOL_LIMITS.minNumber} to ${POOL_LIMITS.maxNumber}.`,
    };
  }

  const availableNumbers = max - min + 1;

  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > availableNumbers
  ) {
    return {
      ok: false,
      error: `${poolLabel} must choose between 1 and ${availableNumbers} numbers.`,
    };
  }

  return { ok: true, pool: { name, quantity, min, max } };
}

export function validatePoolSetup(value: unknown): PoolSetupValidation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Number pool settings are invalid." };
  }

  const input = value as Record<string, unknown>;
  const pool1Validation = validatePoolSettings(input.pool1, "Pool 1");

  if (!pool1Validation.ok) {
    return pool1Validation;
  }

  if (input.pool2 === null) {
    return {
      ok: true,
      setup: { pool1: pool1Validation.pool, pool2: null },
    };
  }

  const pool2Validation = validatePoolSettings(input.pool2, "Pool 2");

  if (!pool2Validation.ok) {
    return pool2Validation;
  }

  return {
    ok: true,
    setup: {
      pool1: pool1Validation.pool,
      pool2: pool2Validation.pool,
    },
  };
}
