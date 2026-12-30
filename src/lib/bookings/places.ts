/**
 * The places the console can price. An address it does not recognize gets no
 * fare: a figure based on a guessed distance must not reach a customer.
 */

export type Area = { label: string; miles: number; minutes: number };

// A name followed by one of these is a street, not the place: "E Reno Ave" is local.
const STREET =
  "(?!\\s+(?:ave|avenue|st|street|rd|road|blvd|boulevard|dr|drive|way|lane|ln|ct|court|pkwy|parkway|pl|place|cir|circle|hwy|highway|trail|trl|ter|terrace)\\b)";

const OTHER_TOWNS = new RegExp(
  `\\b(?:pahrump|mesquite|laughlin|boulder city|primm|reno|carson city|indian springs|moapa|overton|tonopah|elko|los angeles|lax|san diego|san francisco|phoenix|st\\.? george|barstow|kingman)\\b${STREET}`,
  "i",
);

// "Jean" is also a first name, as in "Jean Georges Steakhouse".
const JEAN = /(?:^|,)\s*jean\s*(?=$|,|\d|\s(?:NV|Nevada)\b)/i;

const CODES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";

const STATES =
  "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming";

// Only where a state belongs, so that "California Hotel" and "Washington Ave" stay local.
const STATE_PART = new RegExp(`,\\s*(?:${CODES}|${STATES})\\.?(?=\\s*(?:$|,|\\(|\\d{5}|USA\\b|United States))`, "i");
const STATE_ZIP = new RegExp(`\\b(?:${CODES})\\s+\\d{5}\\b`);

export const isOutsideValley = (address: string): boolean =>
  [OTHER_TOWNS, JEAN, STATE_PART, STATE_ZIP].some((pattern) => pattern.test(address));

export const CONVENTION: Area = { label: "Las Vegas Convention Center", miles: 2.2, minutes: 12 };
export const CONVENTION_NAMES = /\b(?:convention center|convention ctr|lvcc|west hall)\b/i;

const STRIP: Area = { label: "Las Vegas Strip", miles: 3.5, minutes: 15 };

const STRIP_NAMES = new RegExp(
  `\\b(?:strip|bellagio|wynn|encore|venetian|palazzo|sands expo|aria|vdara|cosmopolitan|caesars|mgm|mandalay|resorts? world|planet hollywood|flamingo|linq|harrah['’]?s|horseshoe|cromwell|paris(?=\\s+(?:las vegas|hotel|casino|resort)\\b)|new york[\\s,-]+new york|luxor|excalibur|waldorf astoria|four seasons|treasure island|trump (?:international|tower|hotel)|fontainebleau|sahara|circus circus|sphere|t-?mobile arena|allegiant stadium)\\b${STREET}`,
  "i",
);

// Ordered: "Lake Las Vegas, Henderson" is the lake, and "Downtown Summerlin" is in Summerlin.
const CATALOGUE: Array<[RegExp, Area]> = [
  [/\blake las vegas\b/i, { label: "Lake Las Vegas", miles: 23, minutes: 34 }],
  [STRIP_NAMES, STRIP],
  [
    /\b(?:downtown(?!\s+(?:summerlin|henderson))|fremont|circa|golden nugget|container park)\b/i,
    { label: "Downtown Las Vegas", miles: 11, minutes: 22 },
  ],
  // Lake Mead Boulevard runs across the north of the valley, not through Henderson.
  [
    /\b(?:henderson|green valley|lake mead(?!\s+(?:blvd|boulevard)\b))\b/i,
    { label: "Henderson", miles: 17, minutes: 28 },
  ],
  [/\b(?:summerlin|red rock|tpc)\b/i, { label: "Summerlin", miles: 21, minutes: 32 }],
  [CONVENTION_NAMES, CONVENTION],
  // Last, so that a named place on the boulevard wins.
  // The boulevard runs for miles, so an unnamed address needs a Strip house number (2000 to 3999).
  [
    /\b[23]\d{3} (?:(?:s\.?|south) las vegas (?:blvd|boulevard)\b|las vegas (?:blvd|boulevard)\.? (?:s|south)\b)/i,
    STRIP,
  ],
];

export const findArea = (address: string): Area | null =>
  isOutsideValley(address) ? null : (CATALOGUE.find(([pattern]) => pattern.test(address))?.[1] ?? null);
