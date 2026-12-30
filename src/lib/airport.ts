/**
 * Decides whether an address is Harry Reid International, which sets the flat
 * rate, the airport fee and the arrival instructions in guest letters.
 */

// Case-sensitive: "las" is part of "Las Vegas" and "Dallas". The lookahead covers all-caps addresses.
const LAS_CODE = /\bLAS\b(?!\s+VEGAS)/;

// North Las Vegas Airport is a different field, so it must not match "Las Vegas Airport".
const LAS_NAMES =
  /\b(?:harry reid|mccarran|(?<!north )las vegas (?:international |intl\.? )?airport|las airport|terminal [13])\b/i;

export const isLasAirport = (address: string): boolean => LAS_CODE.test(address) || LAS_NAMES.test(address);
