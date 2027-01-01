export const calls = [];

export const router = {
  dismissTo: (...args) => calls.push({ method: "dismissTo", args }),
  back: (...args) => calls.push({ method: "back", args }),
};

export function reset() {
  calls.length = 0;
}
