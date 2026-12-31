type SeedPricingRule = {
  vehicleClass: string;
  displayName: string;
  flatAirportRate: string;
  hourlyMinimum: string;
  hourlyRate: string;
  perMileRate: string;
  airportFee: string;
  fuelSurcharge: string;
  gratuityPct: string;
  passengerCapacity: number;
  baggageCapacity: number;
  notes: string;
};

export const PRICING_SEED: SeedPricingRule[] = [
  {
    vehicleClass: "sedan",
    displayName: "Executive Sedan",
    flatAirportRate: "95.00",
    hourlyMinimum: "285.00",
    hourlyRate: "95.00",
    perMileRate: "4.75",
    airportFee: "12.00",
    fuelSurcharge: "6.00",
    gratuityPct: "20.00",
    passengerCapacity: 3,
    baggageCapacity: 3,
    notes: "Default airport transfer class. Meet-and-greet included for corporate accounts.",
  },
  {
    vehicleClass: "vip_suv",
    displayName: "VIP SUV",
    flatAirportRate: "145.00",
    hourlyMinimum: "375.00",
    hourlyRate: "125.00",
    perMileRate: "6.25",
    airportFee: "12.00",
    fuelSurcharge: "8.00",
    gratuityPct: "20.00",
    passengerCapacity: 6,
    baggageCapacity: 6,
    notes: "Staging for boards and families. Baggage-claim meet-and-greet is standard at LAS.",
  },
  {
    vehicleClass: "executive_sprinter",
    displayName: "Executive Sprinter",
    flatAirportRate: "215.00",
    hourlyMinimum: "485.00",
    hourlyRate: "165.00",
    perMileRate: "8.50",
    airportFee: "18.00",
    fuelSurcharge: "10.00",
    gratuityPct: "20.00",
    passengerCapacity: 12,
    baggageCapacity: 12,
    notes: "Convention and delegation work. Dispatch confirms the event window for convention rates.",
  },
];
