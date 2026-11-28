export function parse(input: unknown): Result {
	const raw: any = input; // internal, not exported
	return raw as Result;
}
export const company = "acme";
export const anyOf = <T>(xs: T[]) => xs[0];
