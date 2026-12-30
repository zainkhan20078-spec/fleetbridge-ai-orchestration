const FLEET_MANIFEST_XML = `<fleet_manifest version="2026.1" operator="Personal Sedan Services" base="Las Vegas, NV">
  <staging_rules>
    <rule>Vehicles are staged 15 minutes before pickup. The chauffeur never arrives at the curb before the passenger is visible or the flight has landed.</rule>
    <rule>All vehicles must be detailed and interior-inspected before every dispatch. Water, phone chargers and a quiet cabin are standard, not upsells.</rule>
    <rule>Vehicle assignment is final on the manifest. Do not promise a class that is not listed below.</rule>
  </staging_rules>
  <vehicle_classes>
    <vehicle class="sedan" code="SEDAN" label="Executive Sedan">
      <example>Cadillac XTS, Mercedes-Benz E-Class, BMW 5 Series</example>
      <passengers>3</passengers><baggage>3</baggage>
      <chauffeur_attire>Dark suit, tie, white gloves on airport arrivals.</chauffeur_attire>
      <use_cases>Airport transfers, single executive roadshows, discreet point-to-point.</use_cases>
    </vehicle>
    <vehicle class="vip_suv" code="VIP_SUV" label="VIP SUV">
      <example>Cadillac Escalade ESV, Chevrolet Suburban, Mercedes-Benz GLS</example>
      <passengers>6</passengers><baggage>6</baggage>
      <chauffeur_attire>Dark suit, no tie after 20:00 local.</chauffeur_attire>
      <use_cases>Families, small boards, golf bags, oversized luggage.</use_cases>
    </vehicle>
    <vehicle class="executive_sprinter" code="SPRINTER" label="Executive Sprinter">
      <example>Mercedes-Benz Sprinter 2500 with conference seating</example>
      <passengers>12</passengers><baggage>12</baggage>
      <chauffeur_attire>Dark suit, tie, white gloves at all times.</chauffeur_attire>
      <use_cases>Roadshows, boards, convention delegations, production crews.</use_cases>
    </vehicle>
  </vehicle_classes>
  <substitution_policy>
    <rule>Upgrades at no additional charge are permitted when the reserved class is unavailable.</rule>
    <rule>Downgrades require dispatch approval. Never downgrade a corporate account without written notice.</rule>
  </substitution_policy>
</fleet_manifest>`;

export const LAS_AIRPORT_XML = `<las_airport_procedures version="2026.1" airport="Harry Reid International Airport (LAS)" city="Las Vegas">
  <terminals>
    <terminal name="Terminal 1" airlines="Allegiant, American, Delta, Southwest, Sun Country" baggage_claim="Level 0" />
    <terminal name="Terminal 3" airlines="Aer Lingus, Aeromexico, Air Canada, Air France, Alaska, Avelo, Avianca, Breeze, British Airways, Condor, Contour, Copa, Discover, Edelweiss, Flair, Frontier, Hawaiian, JetBlue, KLM, Korean Air, Porter, Qantas, United, Virgin Atlantic, Viva Aerobus, Volaris, WestJet" baggage_claim="Level 0" />
    <note>Airline assignments change. Check the airport's list at harryreidairport.com/flights/airlines before naming a terminal.</note>
  </terminals>
  <meet_and_greet>
    <trigger>Corporate accounts, VIP SUV and Executive Sprinter reservations, unaccompanied minors, international arrivals, and any passenger with 3+ checked bags.</trigger>
    <procedure>Chauffeur meets the passenger at baggage claim holding a Personal Sedan Services tablet sign with the passenger surname only. No company branding is shouted aloud.</procedure>
    <timing>Chauffeur enters the terminal 10 minutes after wheels-down. Dispatch checks the flight's arrival time and adjusts the pickup.</timing>
    <waiting_time>60 complimentary minutes from wheels-down. Thereafter billed at the prevailing hourly rate in 15-minute increments.</waiting_time>
  </meet_and_greet>
  <curbside_pickup>
    <trigger>Sedan point-to-point transfers with carry-on only, and corporate travellers who explicitly request curbside.</trigger>
    <procedure>Passenger is directed to the outer curb of the ticketed terminal between pillars. Chauffeur may hold curbside for 5 minutes maximum; airport enforcement tows after that.</procedure>
    <limo_holding>When curbside holding is unavailable, the chauffeur stages in the designated limousine lot on Level 0 and re-enters on passenger notification.</limo_holding>
  </curbside_pickup>
  <arrivals_discipline>
    <rule>Chauffeurs never call the passenger before wheels-down unless the flight is delayed more than 30 minutes.</rule>
    <rule>Every inbound flight is verified against the airline record before the manifest is released.</rule>
    <rule>Late-night arrivals after 23:00 local are greeted curbside by default to reduce terminal congestion risk.</rule>
  </arrivals_discipline>
  <communication_templates>
    <template event="flight_delay">"Good evening, [Surname]. We have you arriving at [time] on [airline] [flight]. Your chauffeur will be at baggage claim, Terminal [n]. Your rate is unchanged."</template>
    <template event="chauffeur_on_site">"Good evening, [Surname]. Your chauffeur, [Name], is on site. Vehicle: [black sedan / black SUV]. Reply to this message if you need assistance with luggage."</template>
  </communication_templates>
</las_airport_procedures>`;

export const CORPORATE_PRICING_XML = `<corporate_pricing_rules version="2026.1" effective="2026-01-01" currency="USD">
  <billing_models note="One applies per trip, in this order. Fuel surcharge is added to each, then gratuity at 20% of the subtotal. The airport fee is added to any trip that starts or ends at LAS.">
    <model name="hourly_disposal" applies="As-directed hourly service" rule="Booked hours at the class hourly rate, never less than the class minimum of 3 hours. The minimum is used when no hours are given. Overtime is agreed in writing before the chauffeur is released." />
    <model name="airport_flat" applies="LAS airport transfers" rule="Flat rate per vehicle class. Airport fee and fuel surcharge are added on top." />
    <model name="convention_flat" applies="Non-airport trips to or from the Las Vegas Convention Center or an Expo venue" rule="125% of the class airport flat rate. Event windows are not checked; dispatch confirms them." />
    <model name="mileage" applies="All other transfers" rule="Trips within one area are billed at the 10-mile minimum at the class per-mile rate. No distance is known between areas, so dispatch sets that fare." />
  </billing_models>
  <constraints>
    <constraint>Quoted totals must be presented as: base rate, airport fee (if applicable), fuel surcharge, gratuity and total. Never quote a rounded estimate.</constraint>
    <constraint>Letters state the calculated fare. When the Limo Anywhere fare differs from it by more than 5%, the letter must say the fare is pending dispatch review.</constraint>
    <constraint>Corporate accounts are on 30-day net terms. Retail clients prepay. Do not extend credit. Contracted account rates are not applied automatically; dispatch adjusts them.</constraint>
    <constraint>Discounts, hold fees and no-show fees are outside AI scope and require a human account executive.</constraint>
    <constraint>Unrecognized address: no fare is stated and dispatch sets it. Hourly hire does not depend on distance.</constraint>
  </constraints>
  <resolved_lanes>
    <lane from="LAS" to="Las Vegas Strip" miles="3.5" minutes="15" mode="airport_flat" />
    <lane from="LAS" to="Downtown Las Vegas" miles="11.0" minutes="22" mode="airport_flat" />
    <lane from="LAS" to="Henderson" miles="17.0" minutes="28" mode="airport_flat" />
    <lane from="LAS" to="Summerlin" miles="21.0" minutes="32" mode="airport_flat" />
    <lane from="LAS" to="Lake Las Vegas" miles="23.0" minutes="34" mode="airport_flat" />
    <lane from="Las Vegas Strip" to="Las Vegas Convention Center" miles="2.2" minutes="12" mode="convention_flat" />
  </resolved_lanes>
</corporate_pricing_rules>`;

const BRAND_VOICE_XML = `<brand_identity version="2026.1">
  <identity>
    <name>Personal Sedan Services</name>
    <established>2000</established>
    <headquarters>Las Vegas, Nevada</headquarters>
    <positioning>Discreet, exacting chauffeured transportation for executives, boards and their guests.</positioning>
  </identity>
  <voice>
    <attribute>Hyper-formal. Never casual, never familiar.</attribute>
    <attribute>Concise. Zero fluff, zero filler, zero exclamation marks.</attribute>
    <attribute>Respectful. Address the guest by honored surname.</attribute>
    <attribute>Luxury-focused. Restraint is the signal; never list features as sales copy.</attribute>
  </voice>
  <prohibitions>
    <prohibition>Do not use emoji, slang, contractions in formal drafts, or marketing superlatives.</prohibition>
    <prohibition>Do not invent pricing, availability, drivers, flight times or amenities.</prohibition>
    <prohibition>Do not disclose other passengers, other corporate accounts, or internal escalation notes.</prohibition>
  </prohibitions>
  <signature>Personal Sedan Services, Reservations, Las Vegas, Nevada, (702) 555-0140</signature>
</brand_identity>`;

type SeedKnowledgeDoc = {
  slug: string;
  name: string;
  category: "system_instruction" | "knowledge_artifact";
  description: string;
  xmlContent: string;
};

export const KNOWLEDGE_SEED: SeedKnowledgeDoc[] = [
  {
    slug: "brand-identity",
    name: "Brand Identity & Voice",
    category: "system_instruction",
    description:
      "Core brand voice guardrails injected into every Claude call: hyper-formal, concise, luxury-first.",
    xmlContent: BRAND_VOICE_XML,
  },
  {
    slug: "fleet-manifest",
    name: "Fleet Manifest & Staging Rules",
    category: "knowledge_artifact",
    description:
      "Vehicle classes (Sedan, VIP SUV, Executive Sprinter), capacities, chauffeur attire and staging discipline.",
    xmlContent: FLEET_MANIFEST_XML,
  },
  {
    slug: "las-airport-procedures",
    name: "LAS Airport Meet & Greet Procedures",
    category: "knowledge_artifact",
    description:
      "Terminal guidance, baggage claim meet-and-greet versus curbside pickup, holding and waiting-time rules at Harry Reid International.",
    xmlContent: LAS_AIRPORT_XML,
  },
  {
    slug: "corporate-pricing-rules",
    name: "Corporate Pricing & Billing Constraints",
    category: "knowledge_artifact",
    description:
      "Convention flat rates versus mileage billing, itemized rate presentation and AI pricing prohibitions.",
    xmlContent: CORPORATE_PRICING_XML,
  },
];
