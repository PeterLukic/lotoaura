export const MIN_SUPPORTED_BIRTH_DATE = "1901-01-01";
export const MAX_SUPPORTED_BIRTH_DATE = "2100-12-31";
export const SUPPORTED_BIRTH_DATE_RANGE =
  "January 1, 1901 through December 31, 2100";

export type ZodiacSign = {
  name: string;
  symbol: string;
};

export type ZodiacCalculation =
  | {
      ok: true;
      western: ZodiacSign;
      chinese: ZodiacSign;
    }
  | {
      ok: false;
      code: "invalid-date" | "outside-supported-range" | "calendar-unavailable";
      error: string;
    };

const chineseZodiacSigns: ZodiacSign[] = [
  { name: "Rat", symbol: "🐀" },
  { name: "Ox", symbol: "🐂" },
  { name: "Tiger", symbol: "🐅" },
  { name: "Rabbit", symbol: "🐇" },
  { name: "Dragon", symbol: "🐉" },
  { name: "Snake", symbol: "🐍" },
  { name: "Horse", symbol: "🐎" },
  { name: "Goat", symbol: "🐐" },
  { name: "Monkey", symbol: "🐒" },
  { name: "Rooster", symbol: "🐓" },
  { name: "Dog", symbol: "🐕" },
  { name: "Pig", symbol: "🐖" },
];

function parseDateOnly(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) {
    return null;
  }

  return { year, month, day };
}

function getWesternZodiac(month: number, day: number): ZodiacSign {
  const monthDay = month * 100 + day;

  if (monthDay >= 1222 || monthDay <= 119) {
    return { name: "Capricorn", symbol: "♑" };
  }
  if (monthDay <= 218) return { name: "Aquarius", symbol: "♒" };
  if (monthDay <= 320) return { name: "Pisces", symbol: "♓" };
  if (monthDay <= 419) return { name: "Aries", symbol: "♈" };
  if (monthDay <= 520) return { name: "Taurus", symbol: "♉" };
  if (monthDay <= 620) return { name: "Gemini", symbol: "♊" };
  if (monthDay <= 722) return { name: "Cancer", symbol: "♋" };
  if (monthDay <= 822) return { name: "Leo", symbol: "♌" };
  if (monthDay <= 922) return { name: "Virgo", symbol: "♍" };
  if (monthDay <= 1022) return { name: "Libra", symbol: "♎" };
  if (monthDay <= 1121) return { name: "Scorpio", symbol: "♏" };
  return { name: "Sagittarius", symbol: "♐" };
}

function getChineseZodiac(
  year: number,
  month: number,
  day: number,
): ZodiacSign | null {
  try {
    const formatter = new Intl.DateTimeFormat("en-US-u-ca-chinese", {
      calendar: "chinese",
      timeZone: "UTC",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });

    if (formatter.resolvedOptions().calendar !== "chinese") {
      return null;
    }

    // Noon UTC preserves the submitted Gregorian calendar day in every call.
    // The Chinese calendar's relatedYear changes on Lunar New Year, so dates
    // before that boundary correctly remain in the preceding zodiac year.
    const calendarDate = new Date(Date.UTC(year, month - 1, day, 12));
    const calendarParts = formatter.formatToParts(calendarDate) as Array<{
      type: string;
      value: string;
    }>;
    const relatedYearPart = calendarParts.find(
      (part) => part.type === "relatedYear",
    );
    const relatedYear = Number(relatedYearPart?.value);

    if (!Number.isInteger(relatedYear)) {
      return null;
    }

    const zodiacIndex = ((relatedYear - 4) % 12 + 12) % 12;
    return chineseZodiacSigns[zodiacIndex];
  } catch {
    return null;
  }
}

/**
 * Calculates both signs from a Gregorian date-only string.
 *
 * The supported range matches the Hong Kong Observatory's published
 * Gregorian-Lunar conversion tables (1901-2100). Chinese zodiac years change
 * on Lunar New Year, as represented by Intl's Chinese-calendar relatedYear,
 * rather than on January 1 or from the Gregorian birth year alone.
 */
export function calculateZodiacSigns(dateOfBirth: string): ZodiacCalculation {
  const parsedDate = parseDateOnly(dateOfBirth);

  if (!parsedDate) {
    return {
      ok: false,
      code: "invalid-date",
      error: "Enter a valid date of birth.",
    };
  }

  if (
    dateOfBirth < MIN_SUPPORTED_BIRTH_DATE ||
    dateOfBirth > MAX_SUPPORTED_BIRTH_DATE
  ) {
    return {
      ok: false,
      code: "outside-supported-range",
      error: `Date of birth must be within the supported range: ${SUPPORTED_BIRTH_DATE_RANGE}.`,
    };
  }

  const chinese = getChineseZodiac(
    parsedDate.year,
    parsedDate.month,
    parsedDate.day,
  );

  if (!chinese) {
    return {
      ok: false,
      code: "calendar-unavailable",
      error: "Chinese zodiac calculation is not available in this environment.",
    };
  }

  return {
    ok: true,
    western: getWesternZodiac(parsedDate.month, parsedDate.day),
    chinese,
  };
}
