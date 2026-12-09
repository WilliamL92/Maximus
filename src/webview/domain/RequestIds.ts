/** One counter for every request kind, so a late answer is told apart. */
export class RequestIds {
  private nextId = 1;

  next(): number {
    return this.nextId++;
  }
}
