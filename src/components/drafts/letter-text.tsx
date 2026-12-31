import { Fragment } from "react";

/** Lets a long address wrap after "@" or a dot instead of in the middle of a word. */
export function Address({ value }: { value: string }) {
  return value.split(/(?<=[@.])/).map((part, index) => (
    <Fragment key={index}>
      {part}
      <wbr />
    </Fragment>
  ));
}

const PHONE = /(\(\d{3}\) \d{3}-\d{4}|\+1 \d{3} \d{3} \d{4})/;

/** The split keeps each phone number at an odd index, where it is held on one line. */
export function LetterBody({ body }: { body: string }) {
  return body.split(PHONE).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}
