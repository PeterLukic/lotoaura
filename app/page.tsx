"use client";

import { useEffect, useState, type FormEvent } from "react";

import {
  CUSTOM_LOTTERY_GAME_ID,
  CUSTOM_POOL_LIMITS,
  getPresetLotteryGame,
  isLotteryGenerationResult,
  LOTTERY_GAMES,
  validateCustomPools,
  type LotteryGameId,
  type LotteryGenerationResult,
  type LotteryPoolRule,
  type LotteryResultPool,
} from "@/lib/lottery-games";
import {
  calculateZodiacSigns,
  MAX_SUPPORTED_BIRTH_DATE,
  MIN_SUPPORTED_BIRTH_DATE,
} from "@/lib/zodiac";

type Country = {
  code: string;
  name: string;
};

type CustomPoolDraft = {
  id: number;
  name: string;
  quantity: string;
  min: string;
  max: string;
};

const INITIAL_CUSTOM_POOLS: CustomPoolDraft[] = [
  { id: 1, name: "Main numbers", quantity: "5", min: "1", max: "50" },
];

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

export default function Home() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [countryError, setCountryError] = useState("");
  const [countries, setCountries] = useState<Country[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [selectedCountryCode, setSelectedCountryCode] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [todayDate, setTodayDate] = useState(MAX_SUPPORTED_BIRTH_DATE);
  const [selectedGameId, setSelectedGameId] = useState<LotteryGameId>(
    LOTTERY_GAMES[0].id,
  );
  const [customPools, setCustomPools] = useState(INITIAL_CUSTOM_POOLS);
  const [nextCustomPoolId, setNextCustomPoolId] = useState(2);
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

    const totalNumbers = result.pools.reduce(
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

  const selectedPreset = getPresetLotteryGame(selectedGameId);
  const selectedFormatName = selectedPreset?.name ?? "Custom format";
  const selectedFormatCount = selectedPreset
    ? selectedPreset.pools.map((pool) => pool.quantity).join("+")
    : `${customPools.length}P`;
  const visibleResultPools = result
    ? getVisibleResultPools(result.pools, visibleNumberCount)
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

  function updateCustomPool(
    id: number,
    field: Exclude<keyof CustomPoolDraft, "id">,
    value: string,
  ) {
    setCustomPools((current) =>
      current.map((pool) =>
        pool.id === id ? { ...pool, [field]: value } : pool,
      ),
    );
    resetResult();
  }

  function addCustomPool() {
    if (customPools.length >= CUSTOM_POOL_LIMITS.maxPools) return;

    setCustomPools((current) => [
      ...current,
      {
        id: nextCustomPoolId,
        name: `Pool ${current.length + 1}`,
        quantity: "1",
        min: "1",
        max: "10",
      },
    ]);
    setNextCustomPoolId((current) => current + 1);
    resetResult();
  }

  function removeCustomPool(id: number) {
    setCustomPools((current) =>
      current.length > 1 ? current.filter((pool) => pool.id !== id) : current,
    );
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

    let customPoolRules: LotteryPoolRule[] | undefined;

    if (selectedGameId === CUSTOM_LOTTERY_GAME_ID) {
      const customPoolValidation = validateCustomPools(
        customPools.map((pool) => ({
          name: pool.name,
          quantity: Number(pool.quantity),
          min: Number(pool.min),
          max: Number(pool.max),
        })),
      );

      if (!customPoolValidation.ok) {
        setError(customPoolValidation.error);
        setIsLoading(false);
        return;
      }

      customPoolRules = customPoolValidation.pools;
    }

    const payload = {
      firstName: String(formData.get("firstName") ?? ""),
      lastName: String(formData.get("lastName") ?? ""),
      dateOfBirth: submittedDateOfBirth,
      birthCountry: String(formData.get("birthCountry") ?? ""),
      gameId: selectedGameId,
      ...(customPoolRules ? { customPools: customPoolRules } : {}),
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
          <span>{selectedFormatName} format</span>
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

          <label className="field-full">
            Lottery game
            <select
              name="lotteryGame"
              value={selectedGameId}
              onChange={(event) => {
                setSelectedGameId(event.target.value as LotteryGameId);
                resetResult();
              }}
            >
              {LOTTERY_GAMES.map((game) => (
                <option key={game.id} value={game.id}>
                  {game.name}
                </option>
              ))}
              <option value={CUSTOM_LOTTERY_GAME_ID}>Custom format</option>
            </select>
          </label>

          {selectedPreset ? (
            <section className="game-rules field-full" aria-live="polite">
              <div className="game-rules-heading">
                <span>Game rules</span>
                <strong>{selectedPreset.name}</strong>
              </div>
              <div className="game-rule-list">
                {selectedPreset.pools.map((pool) => (
                  <div className="game-rule" key={pool.name}>
                    <strong>{pool.name}</strong>
                    <span>
                      Choose {pool.quantity} unique{" "}
                      {pool.quantity === 1 ? "number" : "numbers"} from{" "}
                      {pool.min}–{pool.max}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <fieldset className="custom-pools field-full">
              <legend>Custom number pools</legend>

              <div className="custom-pool-list">
                {customPools.map((pool, index) => (
                  <div className="custom-pool" key={pool.id}>
                    <div className="custom-pool-heading">
                      <strong>Pool {index + 1}</strong>
                      <button
                        className="remove-pool-button"
                        type="button"
                        onClick={() => removeCustomPool(pool.id)}
                        disabled={customPools.length === 1}
                        aria-label={`Remove pool ${index + 1}`}
                      >
                        Remove
                      </button>
                    </div>

                    <div className="custom-pool-fields">
                      <label className="pool-label-field">
                        Label
                        <input
                          type="text"
                          value={pool.name}
                          onChange={(event) =>
                            updateCustomPool(
                              pool.id,
                              "name",
                              event.target.value,
                            )
                          }
                          maxLength={CUSTOM_POOL_LIMITS.maxLabelLength}
                          placeholder="Main numbers"
                          required
                        />
                      </label>
                      <label>
                        Quantity
                        <input
                          type="number"
                          min="1"
                          max={CUSTOM_POOL_LIMITS.maxTotalQuantity}
                          step="1"
                          value={pool.quantity}
                          onChange={(event) =>
                            updateCustomPool(
                              pool.id,
                              "quantity",
                              event.target.value,
                            )
                          }
                          required
                        />
                      </label>
                      <label>
                        Minimum
                        <input
                          type="number"
                          min={CUSTOM_POOL_LIMITS.minNumber}
                          max={CUSTOM_POOL_LIMITS.maxNumber}
                          step="1"
                          value={pool.min}
                          onChange={(event) =>
                            updateCustomPool(
                              pool.id,
                              "min",
                              event.target.value,
                            )
                          }
                          required
                        />
                      </label>
                      <label>
                        Maximum
                        <input
                          type="number"
                          min={CUSTOM_POOL_LIMITS.minNumber}
                          max={CUSTOM_POOL_LIMITS.maxNumber}
                          step="1"
                          value={pool.max}
                          onChange={(event) =>
                            updateCustomPool(
                              pool.id,
                              "max",
                              event.target.value,
                            )
                          }
                          required
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>

              <button
                className="add-pool-button"
                type="button"
                onClick={addCustomPool}
                disabled={customPools.length >= CUSTOM_POOL_LIMITS.maxPools}
              >
                <span aria-hidden="true">+</span> Add number pool
              </button>
              <span className="field-hint">
                Add up to {CUSTOM_POOL_LIMITS.maxPools} pools and choose up to{" "}
                {CUSTOM_POOL_LIMITS.maxTotalQuantity} numbers in total. Labels
                must be unique.
              </span>
            </fieldset>
          )}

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
                  {visibleResultPools.map((pool) => (
                    <section className="draw-result-pool" key={pool.name}>
                      <h3>{pool.name}</h3>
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
