export type LotteryPoolRule = {
  name: string;
  quantity: number;
  min: number;
  max: number;
};

export type LotteryGameDefinition = {
  id: string;
  name: string;
  pools: readonly LotteryPoolRule[];
};

export type LotteryResultPool = {
  name: string;
  numbers: number[];
};

export type LotteryGenerationResult = {
  pools: LotteryResultPool[];
  reading: string;
};

export function isLotteryGenerationResult(
  value: unknown,
): value is LotteryGenerationResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const result = value as Record<string, unknown>;

  return (
    Array.isArray(result.pools) &&
    result.pools.length > 0 &&
    result.pools.every((pool) => {
      if (!pool || typeof pool !== "object" || Array.isArray(pool)) {
        return false;
      }

      const candidate = pool as Record<string, unknown>;

      return (
        typeof candidate.name === "string" &&
        candidate.name.trim().length > 0 &&
        Array.isArray(candidate.numbers) &&
        candidate.numbers.every(
          (number) => typeof number === "number" && Number.isInteger(number),
        )
      );
    }) &&
    typeof result.reading === "string" &&
    result.reading.trim().length > 0
  );
}

export const LOTTERY_GAMES = [
  {
    id: "euromillions",
    name: "EuroMillions",
    pools: [
      { name: "Main numbers", quantity: 5, min: 1, max: 50 },
      { name: "Lucky Stars", quantity: 2, min: 1, max: 12 },
    ],
  },
  {
    id: "eurojackpot",
    name: "Eurojackpot",
    pools: [
      { name: "Main numbers", quantity: 5, min: 1, max: 50 },
      { name: "Euro numbers", quantity: 2, min: 1, max: 12 },
    ],
  },
  {
    id: "malta-super5",
    name: "Malta Super5",
    pools: [{ name: "Main numbers", quantity: 5, min: 1, max: 49 }],
  },
  {
    id: "us-powerball",
    name: "US Powerball",
    pools: [
      { name: "White balls", quantity: 5, min: 1, max: 69 },
      { name: "Powerball", quantity: 1, min: 1, max: 26 },
    ],
  },
  {
    id: "us-mega-millions",
    name: "US Mega Millions",
    pools: [
      { name: "White balls", quantity: 5, min: 1, max: 70 },
      { name: "Mega Ball", quantity: 1, min: 1, max: 24 },
    ],
  },
] as const satisfies readonly LotteryGameDefinition[];

export type PresetLotteryGameId = (typeof LOTTERY_GAMES)[number]["id"];

export const CUSTOM_LOTTERY_GAME_ID = "custom" as const;

export type LotteryGameId =
  | PresetLotteryGameId
  | typeof CUSTOM_LOTTERY_GAME_ID;

export const CUSTOM_POOL_LIMITS = {
  maxPools: 5,
  maxLabelLength: 40,
  minNumber: 0,
  maxNumber: 99,
  maxTotalQuantity: 100,
} as const;

type CustomPoolValidation =
  | { ok: true; pools: LotteryPoolRule[] }
  | { ok: false; error: string };

export function getPresetLotteryGame(
  id: unknown,
): LotteryGameDefinition | null {
  return LOTTERY_GAMES.find((game) => game.id === id) ?? null;
}

export function validateCustomPools(value: unknown): CustomPoolValidation {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, error: "Add at least one custom number pool." };
  }

  if (value.length > CUSTOM_POOL_LIMITS.maxPools) {
    return {
      ok: false,
      error: `Custom formats can have up to ${CUSTOM_POOL_LIMITS.maxPools} number pools.`,
    };
  }

  const pools: LotteryPoolRule[] = [];
  const poolNames = new Set<string>();
  let totalQuantity = 0;

  for (const [index, rawPool] of value.entries()) {
    if (!rawPool || typeof rawPool !== "object" || Array.isArray(rawPool)) {
      return { ok: false, error: `Custom pool ${index + 1} is invalid.` };
    }

    const input = rawPool as Record<string, unknown>;
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const quantity = input.quantity;
    const min = input.min;
    const max = input.max;

    if (
      !name ||
      name.length > CUSTOM_POOL_LIMITS.maxLabelLength ||
      !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} '&()+./-]*$/u.test(name)
    ) {
      return {
        ok: false,
        error: `Custom pool ${index + 1} needs a label using letters, numbers, spaces, or simple punctuation.`,
      };
    }

    const normalizedName = name.toLocaleLowerCase("en-US");

    if (poolNames.has(normalizedName)) {
      return { ok: false, error: "Custom pool labels must be unique." };
    }

    if (
      typeof min !== "number" ||
      !Number.isInteger(min) ||
      typeof max !== "number" ||
      !Number.isInteger(max) ||
      min < CUSTOM_POOL_LIMITS.minNumber ||
      max > CUSTOM_POOL_LIMITS.maxNumber ||
      min > max
    ) {
      return {
        ok: false,
        error: `Custom pool ${index + 1} needs an integer range from ${CUSTOM_POOL_LIMITS.minNumber} to ${CUSTOM_POOL_LIMITS.maxNumber}.`,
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
        error: `Custom pool ${index + 1} must choose between 1 and ${availableNumbers} numbers.`,
      };
    }

    totalQuantity += quantity;

    if (totalQuantity > CUSTOM_POOL_LIMITS.maxTotalQuantity) {
      return {
        ok: false,
        error: `Custom formats can choose up to ${CUSTOM_POOL_LIMITS.maxTotalQuantity} numbers in total.`,
      };
    }

    poolNames.add(normalizedName);
    pools.push({ name, quantity, min, max });
  }

  return { ok: true, pools };
}
