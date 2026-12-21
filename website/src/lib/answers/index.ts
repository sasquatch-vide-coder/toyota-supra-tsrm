import { mk2 } from "./mk2";
import { mk3 } from "./mk3";
import { mk4 } from "./mk4";
import type { Answer } from "./types";

export const answers: Answer[] = Object.entries({ mk2, mk3, mk4 })
  .flatMap(([model, entries]) => entries.map(entry => ({ ...entry, model })));

export const answerPath = ({ model, slug }: Pick<Answer, "model" | "slug">) => `/answers/${model}/${slug}`;

export function sourcesFor(answer: Answer) {
  return answer.sources.map(ref => {
    const doc = ref.startsWith("ewd/") ? "ewd" : "tsrm";
    const [section, n] = ref.replace(/^ewd\//, "").split("/");
    const directory = doc === "ewd" ? answer.model + "-ewd" : answer.model;
    return { doc, section, page: Number(n), directory, url: `/${answer.model}/${doc}/${section}/${n}` };
  });
}

export function answersForPage(model: string, doc: string, section: string, page: number) {
  const ref = (doc === "ewd" ? "ewd/" : "") + section + "/" + page;
  return answers.filter(a => a.model === model && a.sources.includes(ref));
}

export function relatedAnswers(entry: Answer) {
  const score = (a: Answer) => Number(a.system === entry.system) * 2 +
    Number(a.sources.some(source => entry.sources.includes(source))) * 3;
  return answers.filter(a => a.model === entry.model && a !== entry && score(a) &&
    (!entry.engine || !a.engine || a.engine === entry.engine))
    .sort((a, b) => score(b) - score(a)).slice(0, 3);
}
