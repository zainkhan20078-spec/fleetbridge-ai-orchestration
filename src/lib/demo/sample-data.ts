/** A day of inbound messages for the daily audit to read. */
export const COMMUNICATION_SEED: Array<{
  channel: "email" | "phone";
  customerName: string;
  subject: string;
  content: string;
  responseTimeSeconds: number;
  minutesAgo: number;
}> = [
  {
    channel: "email",
    customerName: "M. Whitcombe",
    subject: "LAS arrival Thursday 6:40pm",
    content:
      "Good afternoon. We require a sedan from Harry Reid on Thursday, arriving Delta 1042 at 18:40, to the Wynn. Two passengers, one checked bag. Please confirm the rate and the meet-and-greet arrangement.",
    responseTimeSeconds: 318,
    minutesAgo: 40,
  },
  {
    channel: "email",
    customerName: "A. Petrov",
    subject: "Sprinters for board offsite",
    content:
      "We need two Executive Sprinters for a board offsite on the 18th, held hourly from 09:00 to 17:00, departing from the Palazzo. Kindly provide an itemized proposal.",
    responseTimeSeconds: 612,
    minutesAgo: 95,
  },
  {
    channel: "phone",
    customerName: "R. Castellanos",
    subject: "Transcript: roadside delay on I-15",
    content:
      "Caller: 'I'm in the SUV, we've been stopped on I-15 for nine minutes.' Chauffeur: 'There is a collision ahead of Spring Mountain. I am rerouting via Industrial and will hold the corridor. Your arrival at the Bellagio is now 21:52.' Caller: 'Understood. Please tell the restaurant.' Agent: 'Logged. The restaurant has been notified on your behalf.'",
    responseTimeSeconds: 46,
    minutesAgo: 210,
  },
  {
    channel: "email",
    customerName: "C. Okafor",
    subject: "Convention flat rate question",
    content:
      "Does your convention flat rate include gratuity and fuel? We are attending a trade show at the Convention Center in March and are comparing three providers.",
    responseTimeSeconds: 1450,
    minutesAgo: 320,
  },
  {
    channel: "phone",
    customerName: "J. Lindqvist",
    subject: "Transcript: lost item follow-up",
    content:
      "Agent: 'Good evening. Your chauffeur recovered the folio from the rear seat pocket and has secured it in the dispatch office.' Caller: 'That is excellent. I am in the Wynn Salon tower until Friday.' Agent: 'We will courier it tonight to the tower concierge and confirm receipt.'",
    responseTimeSeconds: 88,
    minutesAgo: 430,
  },
  {
    channel: "email",
    customerName: "S. Ahmadi",
    subject: "Last-minute downtown transfer",
    content:
      "I need a sedan from the Strip to downtown in forty minutes. What is the fare? I understand short notice may carry a premium.",
    responseTimeSeconds: 2200,
    minutesAgo: 700,
  },
];
