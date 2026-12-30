import { sql } from "drizzle-orm";
import { artifacts } from "@/db/schema";
import type { BookingLetterMetadata, ReminderMetadata } from "@/lib/drafts/metadata";

/** The keys that link a draft to other rows, as SQL. */
export const metadataText = (
  key: keyof Pick<BookingLetterMetadata, "reservationRowId" | "providerEventId"> | keyof Pick<ReminderMetadata, "invoiceId">,
) => sql`${artifacts.metadata}->>${sql.raw(`'${key}'`)}`;
