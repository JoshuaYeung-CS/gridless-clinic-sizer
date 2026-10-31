// Default inputs for the sizer. One source of truth for the page, the report script and the tests.
//
// Every value carries a `source`: either a cited URL that was fetched, or the label
// "example — replace" for numbers a facility should replace with its own.

export const EXAMPLE = "example — replace";

export const SOURCES = {
  diesel: {
    label: "GlobalPetrolPrices.com, Nigeria diesel, 26 Oct 2026: NGN 1,855.00 / USD 1.38 per litre",
    short: "GlobalPetrolPrices, Nigeria, 26 Oct 2026 (NGN 1,855 = USD 1.38/L)",
    url: "https://www.globalpetrolprices.com/Nigeria/diesel_prices/",
  },
  pvwatts: {
    label: "NLR PVWatts v8 hourly output, 1 kW fixed array, NSRDB PSM V4 Meteosat tmy-2022",
    url: "https://developer.nlr.gov/docs/solar/pvwatts/v8/",
  },
  nasa: {
    label: "NASA POWER daily all-sky surface irradiance, 2001–2024",
    url: "https://power.larc.nasa.gov/docs/services/api/temporal/daily/",
  },
  fuelCurve: {
    label: "Straight-line generator fuel curve (intercept coefficient × rated kW + slope × output), HOMER Pro docs",
    url: "https://homerenergy.com/products/pro/docs/latest/fuel_curve.html",
  },
  hackathon: {
    label: "IAS Global Energy Hackathon brief: 8–20 hours of daily grid outage at Nigerian hospitals",
    short: "IAS hackathon brief: 8–20 h daily outages",
    url: "https://hackathon.anneru.com/",
  },
};

export const CITIES = [
  { key: "kano", city: "Kano", file: "data/kano.json" },
  { key: "abuja", city: "Abuja", file: "data/abuja.json" },
  { key: "lagos", city: "Lagos", file: "data/lagos.json" },
];

// A 20-bed general ward. Watts are average draw while running; duty is the share of the
// window the device is on. Hours are [start, end) on a 24-hour clock; start = end means all day.
export const EQUIPMENT = [
  { name: "Oxygen concentrator", watts: 350, qty: 2, duty: 1.0, start: 0, end: 0, critical: true },
  { name: "Vaccine / blood fridge", watts: 150, qty: 1, duty: 0.5, start: 0, end: 0, critical: true },
  { name: "Infant incubator", watts: 250, qty: 2, duty: 0.6, start: 0, end: 0, critical: true },
  { name: "Patient monitor", watts: 50, qty: 4, duty: 1.0, start: 0, end: 0, critical: true },
  { name: "Suction pump", watts: 200, qty: 1, duty: 0.1, start: 0, end: 0, critical: true },
  { name: "Night clinical lighting", watts: 400, qty: 1, duty: 1.0, start: 18, end: 7, critical: true },
  { name: "General lighting", watts: 15, qty: 20, duty: 1.0, start: 18, end: 23, critical: false },
  { name: "Ceiling fan", watts: 60, qty: 10, duty: 1.0, start: 10, end: 20, critical: false },
  { name: "Office computer", watts: 100, qty: 4, duty: 1.0, start: 8, end: 17, critical: false },
  { name: "Air conditioner (nurses' station)", watts: 1500, qty: 1, duty: 0.5, start: 12, end: 18, critical: false },
];

export const DEFAULTS = {
  city: "kano",
  equipment: EQUIPMENT,

  // grid outage profile (the hackathon brief's range)
  outageMinH: 8,
  outageMaxH: 20,

  // reliability
  reliabilityTarget: 0.005, // 95% upper bound on P(a day with any critical shortfall)
  searchN: 2000,
  confirmN: 5000,
  seed: 20261101,

  // generator
  gensetKW: 15,
  gensetStartFail: 0.05, // chance the generator cannot run for a day's outage (no fuel, fault)
  fuelInterceptLPerHrPerKW: 0.08,
  fuelSlopeLPerKWh: 0.25,
  gensetOMPerHour: 0.5,
  dieselCarriesNonCritical: true,

  // battery
  batteryRoundTrip: 0.9,
  batteryUsableFrac: 0.9,
  batteryReserveFrac: 0.3, // battery energy below this share is kept for critical load
  gridCharge: false, // off by default: supply hours are short and unscheduled
  gridChargeRate: 0.2, // share of usable capacity per hour

  // prices (USD)
  dieselPrice: 1.38,
  gridTariff: 0.15,
  pvCostPerKW: 900,
  battCostPerKWh: 350,
  discountRate: 0.1,
  pvLifeYears: 20,
  battLifeYears: 10,

  // lease-to-own
  downPaymentFrac: 0.1,
  loanRate: 0.18,
  loanTermMonths: 48,

  // design search grid
  pvMaxKW: 40,
  pvStepKW: 4,
  battMaxKWh: 120,
  battStepKWh: 10,
};

// Where each default comes from. Anything not listed as cited is an example to replace.
export const FIELD_SOURCE = {
  dieselPrice: "diesel",
  outageMinH: "hackathon",
  outageMaxH: "hackathon",
};
