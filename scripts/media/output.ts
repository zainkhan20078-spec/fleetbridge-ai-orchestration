import { statSync } from "node:fs";
import path from "node:path";

export const MEDIA = path.resolve(__dirname, "../../docs/media");

export const report = (file: string, note = ""): void => {
  const size = statSync(path.join(MEDIA, file)).size;
  console.log(`${file}  ${Math.round(size / 1024)} KB  ${note}`);
};
