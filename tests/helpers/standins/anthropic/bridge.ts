/** Each request is written to <dir>/<n>/request.json and <dir>/<n>/answer.txt is awaited as the model's text. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { errorReply, type MessagesRequest, type Reply, textReply } from "./replies";

export const bridge = (dir: string, timeoutMs: number): Reply => {
  // A request whose answer has not arrived, so that a retry waits on the same folder.
  const waiting = new Map<string, string>();
  let last = 0;

  const open = (request: MessagesRequest): string => {
    mkdirSync(dir, { recursive: true });
    for (;;) {
      const folder = join(dir, String((last += 1)));
      try {
        mkdirSync(folder);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw error;
      }
      const { system, messages, model, ...parameters } = request;
      const file = join(folder, "request.json");
      // Renamed into place so that a watcher never reads half a file.
      writeFileSync(`${file}.tmp`, JSON.stringify({ system, prompt: messages.at(-1)!.content, model, parameters }, null, 2));
      renameSync(`${file}.tmp`, file);
      return folder;
    }
  };

  return (response, request) => {
    const key = JSON.stringify(request);
    const folder = waiting.get(key) ?? open(request);
    waiting.set(key, folder);
    const answer = join(folder, "answer.txt");
    const deadline = Date.now() + timeoutMs;
    let previous = "";
    const timer = setInterval(() => {
      // Read twice alike: the writer may still be writing.
      const text = existsSync(answer) ? readFileSync(answer, "utf8") : "";
      if (text.trim() && text === previous) {
        clearInterval(timer);
        waiting.delete(key);
        textReply(text.trim())(response, request);
        return;
      }
      previous = text;
      if (Date.now() > deadline) {
        clearInterval(timer);
        errorReply(529, "overloaded_error", `No answer.txt appeared in ${folder}`)(response, request);
      }
    }, 100);
    response.on("close", () => clearInterval(timer));
  };
};
