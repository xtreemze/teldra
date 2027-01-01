export interface Opening {
  id: string;
  revision: string;
  offset: number;
  limit: number;
}

export function validOpening(source: Opening | undefined): source is Opening {
  return !!source && typeof source.id === "string" && !!source.id && typeof source.revision === "string"
    && !!source.revision && Number.isSafeInteger(source.limit) && source.limit > 0
    && Number.isSafeInteger(source.offset) && Math.abs(source.offset) <= source.limit;
}

export function openingProposal(source: Opening, next: number) {
  if (!validOpening(source) || !Number.isSafeInteger(next) || Math.abs(next) > source.limit || next === source.offset)
    throw Error("Choose a different whole centimetre offset within the jamb limits.");
  return {...source, type: "opening.propose.v1", next};
}
