const getAppUrl = (): string =>
  (process.env.PUBLIC_APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
    /\/$/,
    "",
  );

/** Relative deep link used inside the console. */
const artifactPath = (id: string): string => `/outbox?artifact=${id}`;

/** Absolute deep link used in Slack buttons. */
export const artifactUrl = (id: string): string => `${getAppUrl()}${artifactPath(id)}`;
