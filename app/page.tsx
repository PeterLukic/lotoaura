"use client";

import { useEffect, useState, type FormEvent } from "react";

import {
  isLotteryGenerationResult,
  POOL_LIMITS,
  validatePoolSetup,
  type LotteryGenerationResult,
  type LotteryPoolSettings,
  type LotteryResultPool,
} from "@/lib/lottery-pools";
import {
  calculateZodiacSigns,
  MAX_SUPPORTED_BIRTH_DATE,
  MIN_SUPPORTED_BIRTH_DATE,
} from "@/lib/zodiac";

type Country = {
  code: string;
  name: string;
};

type PoolDraft = {
  name: string;
  quantity: string;
  min: string;
  max: string;
};

const INITIAL_POOL_1: PoolDraft = {
  name: "Main numbers",
  quantity: "5",
  min: "1",
  max: "50",
};

const INITIAL_POOL_2: PoolDraft = {
  name: "Bonus numbers",
  quantity: "2",
  min: "1",
  max: "12",
};

function getLocalDateOnly(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getVisibleResultPools(
  pools: LotteryResultPool[],
  visibleNumberCount: number,
) {
  let remainingNumbers = visibleNumberCount;

  return pools.map((pool) => {
    const poolVisibleCount = Math.min(
      pool.numbers.length,
      Math.max(remainingNumbers, 0),
    );

    remainingNumbers -= poolVisibleCount;

    return {
      ...pool,
      numbers: pool.numbers.slice(0, poolVisibleCount),
    };
  });
}

function getResultPools(result: LotteryGenerationResult) {
  return result.pool2 ? [result.pool1, result.pool2] : [result.pool1];
}

function toPoolSettings(pool: PoolDraft): LotteryPoolSettings {
  return {
    name: pool.name,
    quantity: Number(pool.quantity),
    min: Number(pool.min),
    max: Number(pool.max),
  };
}

export default function Home() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [countryError, setCountryError] = useState("");
  const [countries, setCountries] = useState<Country[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [selectedCountryCode, setSelectedCountryCode] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [todayDate, setTodayDate] = useState(MAX_SUPPORTED_BIRTH_DATE);
  const [pool1, setPool1] = useState(INITIAL_POOL_1);
  const [pool2, setPool2] = useState(INITIAL_POOL_2);
  const [isPool2Enabled, setIsPool2Enabled] = useState(false);
  const [result, setResult] = useState<LotteryGenerationResult | null>(null);
  const [visibleNumberCount, setVisibleNumberCount] = useState(0);
  const [isRevealing, setIsRevealing] = useState(false);
  const [animatedNumbers, setAnimatedNumbers] = useState([
    7, 12, 28, 49, 63, 84,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTodayDate(getLocalDateOnly(new Date()));
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    async function loadCountries() {
      try {
        const response = await fetch("/api/countries");
        const data = (await response.json()) as Country[] | { error?: string };

        if (!response.ok || !Array.isArray(data)) {
          throw new Error(
            !Array.isArray(data) && data.error
              ? data.error
              : "Could not load the country list.",
          );
        }

        setCountries(data);
      } catch (caughtError) {
        setCountryError(
          caughtError instanceof Error
            ? caughtError.message
            : "Could not load the country list.",
        );
      } finally {
        setCountriesLoading(false);
      }
    }

    void loadCountries();
  }, []);

  useEffect(() => {
    if (!isLoading) return;

    const interval = window.setInterval(() => {
      setAnimatedNumbers((current) =>
        current.map((number, index) => (number + 7 + index * 3) % 100),
      );
    }, 120);

    return () => window.clearInterval(interval);
  }, [isLoading]);

  useEffect(() => {
    if (!result) return;

    const totalNumbers = getResultPools(result).reduce(
      (total, pool) => total + pool.numbers.length,
      0,
    );
    const revealDelay = Math.max(40, Math.min(250, 6000 / totalNumbers));
    const timers = Array.from({ length: totalNumbers }, (_, index) =>
      window.setTimeout(() => {
        setVisibleNumberCount(index + 1);

        if (index === totalNumbers - 1) {
          setIsRevealing(false);
        }
      }, (index + 1) * revealDelay),
    );

    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [result]);

  const selectedFormatCount = isPool2Enabled
    ? `${pool1.quantity || "0"}+${pool2.quantity || "0"}`
    : pool1.quantity || "0";
  const visibleResultPools = result
    ? getVisibleResultPools(getResultPools(result), visibleNumberCount)
    : [];
  const zodiacCalculation = dateOfBirth
    ? calculateZodiacSigns(dateOfBirth)
    : null;
  const birthDateError =
    dateOfBirth && dateOfBirth > todayDate
      ? "Date of birth cannot be in the future."
      : zodiacCalculation && !zodiacCalculation.ok
        ? zodiacCalculation.error
        : "";
  const zodiacSigns =
    zodiacCalculation?.ok && !birthDateError ? zodiacCalculation : null;

  function resetResult() {
    setResult(null);
    setVisibleNumberCount(0);
    setIsRevealing(false);
  }

  function updatePool(
    poolNumber: 1 | 2,
    field: keyof PoolDraft,
    value: string,
  ) {
    const update = (current: PoolDraft) => ({
      ...current,
      [field]: value,
    });

    if (poolNumber === 1) {
      setPool1(update);
    } else {
      setPool2(update);
    }

    resetResult();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setError("");
    setResult(null);
    setVisibleNumberCount(0);
    setIsRevealing(false);

    const formData = new FormData(event.currentTarget);
    const submittedDateOfBirth = String(formData.get("dateOfBirth") ?? "");
    const submittedZodiacCalculation = calculateZodiacSigns(
      submittedDateOfBirth,
    );

    if (!submittedZodiacCalculation.ok) {
      setError(submittedZodiacCalculation.error);
      setIsLoading(false);
      return;
    }

    if (submittedDateOfBirth > getLocalDateOnly(new Date())) {
      setError("Date of birth cannot be in the future.");
      setIsLoading(false);
      return;
    }

    const poolSetupValidation = validatePoolSetup({
      pool1: toPoolSettings(pool1),
      pool2: isPool2Enabled ? toPoolSettings(pool2) : null,
    });

    if (!poolSetupValidation.ok) {
      setError(poolSetupValidation.error);
      setIsLoading(false);
      return;
    }

    const payload = {
      firstName: String(formData.get("firstName") ?? ""),
      lastName: String(formData.get("lastName") ?? ""),
      dateOfBirth: submittedDateOfBirth,
      birthCountry: String(formData.get("birthCountry") ?? ""),
      ...poolSetupValidation.setup,
    };

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data: unknown = await response.json();

      if (!response.ok) {
        const responseError =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : "Could not generate your numbers.";

        throw new Error(responseError);
      }

      if (!isLotteryGenerationResult(data)) {
        throw new Error("The server returned an invalid lottery result.");
      }

      setIsRevealing(true);
      setResult(data);
    } catch (caughtError) {
      setError(
        caughtError instanceof Error
          ? caughtError.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="page-shell">
      <section className="intro">
        <div className="brand">
          <span className="brand-icon">✦</span>
          <span>
            Loto<span className="brand-light">Aura</span>
          </span>
        </div>

        <p className="eyebrow">AI-INSPIRED LUCKY NUMBERS</p>

        <h1>
          Your story.
          <br />
          Your <span>lucky numbers.</span>
        </h1>



        <p className="intro-text">
          Share a few details about yourself. LotoAura will use your horoscope
          to create a personal number reading.
        </p>



        <div className="range-badge">
          <span className="range-number">{selectedFormatCount}</span>
          <span>{isPool2Enabled ? "Two number pools" : "One number pool"}</span>
        </div>
      </section>


      <section className="form-card">
        <div className="form-heading">
          <p className="eyebrow">YOUR PERSONAL READING</p>
          <h2>Tell us about yourself</h2>
          <p>We’ll use these details to prepare your AI-inspired result.</p>
        </div>



        <div className="draw-stage" aria-live="polite"></div>


        <form className="form-grid" onSubmit={handleSubmit}>
          <label>
            First name
            <input
              name="firstName"
              type="text"
              placeholder="Your first name"
              autoComplete="given-name"
              maxLength={80}
              required
            />
          </label>

          <label>
            Last name
            <input
              name="lastName"
              type="text"
              placeholder="Your last name"
              autoComplete="family-name"
              maxLength={80}
              required
            />
          </label>

          <label>
            Date of birth
            <input
              name="dateOfBirth"
              type="date"
              min={MIN_SUPPORTED_BIRTH_DATE}
              max={todayDate}
              value={dateOfBirth}
              onChange={(event) => setDateOfBirth(event.target.value)}
              aria-describedby="zodiac-summary"
              required
            />
          </label>

          <div
            className="zodiac-summary"
            id="zodiac-summary"
            aria-live="polite"
          >
            {zodiacSigns ? (
              <>
                <div className="zodiac-sign">
                  <span className="zodiac-symbol" aria-hidden="true">
                    {zodiacSigns.western.symbol}
                  </span>
                  <span className="zodiac-details">
                    <span className="zodiac-label">Western zodiac</span>
                    <strong className="zodiac-name">
                      {zodiacSigns.western.name}
                    </strong>
                  </span>
                </div>
                <div className="zodiac-sign">
                  <span className="zodiac-symbol" aria-hidden="true">
                    {zodiacSigns.chinese.symbol}
                  </span>
                  <span className="zodiac-details">
                    <span className="zodiac-label">Chinese zodiac</span>
                    <strong className="zodiac-name">
                      {zodiacSigns.chinese.name}
                    </strong>
                  </span>
                </div>
              </>
            ) : (
              <p
                className={birthDateError ? "zodiac-error" : "zodiac-prompt"}
                role={birthDateError ? "alert" : undefined}
              >
                {birthDateError ||
                  "Choose your date of birth to calculate both zodiac signs."}
              </p>
            )}
          </div>

          <label className="field-full">
            Country of birth
            <select
              name="birthCountry"
              required
              value={
                countries.find(
                  (country) => country.code === selectedCountryCode,
                )?.name ?? ""
              }
              onChange={(event) => {
                const country = countries.find(
                  (item) => item.name === event.target.value,
                );

                setSelectedCountryCode(country?.code ?? "");
              }}
              disabled={countriesLoading || countries.length === 0}
              autoComplete="country-name"
            >
              <option value="" disabled>
                {countriesLoading ? "Loading countries..." : "Select a country"}
              </option>

              {countries.map((country) => (
                <option key={country.code} value={country.name}>
                  {country.name}
                </option>
              ))}
            </select>

            {countryError && (
              <span className="field-hint" role="alert">
                {countryError}
              </span>
            )}
          </label>

          <fieldset className="number-pool field-full">
            <legend>Pool 1</legend>
            <div className="pool-section-heading">
              <strong>Required pool</strong>
              <span>Always included</span>
            </div>
            <div className="pool-fields">
              <label className="pool-label-field">
                Label
                <input
                  type="text"
                  value={pool1.name}
                  onChange={(event) =>
                    updatePool(1, "name", event.target.value)
                  }
                  maxLength={POOL_LIMITS.maxLabelLength}
                  placeholder="Main numbers"
                  required
                />
              </label>
              <label>
                Quantity
                <input
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={pool1.quantity}
                  onChange={(event) =>
                    updatePool(1, "quantity", event.target.value)
                  }
                  required
                />
              </label>
              <label>
                Minimum
                <input
                  type="number"
                  min={POOL_LIMITS.minNumber}
                  max={POOL_LIMITS.maxNumber}
                  step="1"
                  value={pool1.min}
                  onChange={(event) =>
                    updatePool(1, "min", event.target.value)
                  }
                  required
                />
              </label>
              <label>
                Maximum
                <input
                  type="number"
                  min={POOL_LIMITS.minNumber}
                  max={POOL_LIMITS.maxNumber}
                  step="1"
                  value={pool1.max}
                  onChange={(event) =>
                    updatePool(1, "max", event.target.value)
                  }
                  required
                />
              </label>
            </div>
            <span className="field-hint">
              Choose unique numbers from 0–99. Quantity must fit the selected
              range.
            </span>
          </fieldset>

          <fieldset
            className={`number-pool field-full${
              isPool2Enabled ? "" : " pool-disabled"
            }`}
          >
            <legend>Pool 2</legend>
            <label className="pool-toggle">
              <input
                type="checkbox"
                checked={isPool2Enabled}
                onChange={(event) => {
                  setIsPool2Enabled(event.target.checked);
                  resetResult();
                }}
                aria-controls="pool-2-fields"
              />
              <span>Enable optional Pool 2</span>
            </label>
            <div className="pool-fields" id="pool-2-fields">
              <label className="pool-label-field">
                Label
                <input
                  type="text"
                  value={pool2.name}
                  onChange={(event) =>
                    updatePool(2, "name", event.target.value)
                  }
                  maxLength={POOL_LIMITS.maxLabelLength}
                  placeholder="Bonus numbers"
                  disabled={!isPool2Enabled}
                  required={isPool2Enabled}
                />
              </label>
              <label>
                Quantity
                <input
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={pool2.quantity}
                  onChange={(event) =>
                    updatePool(2, "quantity", event.target.value)
                  }
                  disabled={!isPool2Enabled}
                  required={isPool2Enabled}
                />
              </label>
              <label>
                Minimum
                <input
                  type="number"
                  min={POOL_LIMITS.minNumber}
                  max={POOL_LIMITS.maxNumber}
                  step="1"
                  value={pool2.min}
                  onChange={(event) =>
                    updatePool(2, "min", event.target.value)
                  }
                  disabled={!isPool2Enabled}
                  required={isPool2Enabled}
                />
              </label>
              <label>
                Maximum
                <input
                  type="number"
                  min={POOL_LIMITS.minNumber}
                  max={POOL_LIMITS.maxNumber}
                  step="1"
                  value={pool2.max}
                  onChange={(event) =>
                    updatePool(2, "max", event.target.value)
                  }
                  disabled={!isPool2Enabled}
                  required={isPool2Enabled}
                />
              </label>
            </div>
            <span className="field-hint">
              Leave Pool 2 disabled for a single-pool result.
            </span>
          </fieldset>

          <button
            className="continue-button field-full"
            type="submit"
            disabled={
              isLoading ||
              isRevealing ||
              countriesLoading ||
              countries.length === 0
            }
          >
            {isLoading
              ? "Generating..."
              : isRevealing
                ? "Revealing numbers..."
                : "Generate my numbers"}
            <span aria-hidden="true">→</span>
          </button>



          <div className="draw-stage field-full" aria-live="polite">



            {isLoading ? (
              <div className="draw-animation" role="status">
                <div className="draw-orbit">
                  {animatedNumbers.map((number, index) => (
                    <span className="draw-ball" key={index}>
                      {String(number).padStart(2, "0")}
                    </span>
                  ))}
                </div>
                <p className="draw-status">Mixing your numbers...</p>
              </div>
            ) : result ? (
              <>
                <div className="draw-results">
                  {visibleResultPools.map((pool, index) => (
                    <section
                      className="draw-result-pool"
                      key={`${index}-${pool.name}`}
                    >
                      <h3>
                        Pool {index + 1} · {pool.name}
                      </h3>
                      <div className="draw-pool-balls">
                        {pool.numbers.map((number) => (
                          <span className="draw-result-ball" key={number}>
                            {String(number).padStart(2, "0")}
                          </span>
                        ))}
                      </div>
                    </section>
                  ))}

                  {visibleNumberCount === 0 && (
                    <p className="draw-status">Your reading is ready...</p>
                  )}
                </div>

                {!isRevealing && (
                  <p className="draw-reading">{result.reading}</p>
                )}
              </>
            ) : (
              <div className="draw-idle">
                <span className="draw-idle-ball">✦</span>
                <p>Your LotoAura Numbers will appear here</p>
              </div>
            )}
          </div>
        </form>

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}

        <p className="disclaimer">
          For creative entertainment only. AI and astrology cannot predict
          lottery results or improve your odds.
        </p>

      </section>
    </main>
  );
}
