import { SearchQuery } from "../../protocol/WebviewRequest";
import { SearchView } from "../application/ports/SearchView";
import { SearchController } from "../application/SearchController";
import { byId } from "./dom";
import { MiniBar } from "./MiniBar";

export class SearchBar implements SearchView {
  private readonly bar = byId("searchBar", HTMLElement);
  private readonly input = byId("searchInput", HTMLInputElement);
  private readonly caseSensitive = byId("caseSensitive", HTMLInputElement);
  private readonly wholeWord = byId("wholeWord", HTMLInputElement);
  private readonly isRegex = byId("isRegex", HTMLInputElement);
  private readonly count = byId("searchCount", HTMLElement);
  private readonly replaceRow = byId("replaceRow", HTMLElement);
  private readonly progress = new MiniBar(byId("searchProgressBar", HTMLElement));

  open(withReplace: boolean): void {
    this.bar.classList.remove("hidden");
    if (withReplace) this.replaceRow.classList.remove("hidden");
    this.input.focus();
    this.input.select();
  }

  close(): void {
    this.bar.classList.add("hidden");
    this.replaceRow.classList.add("hidden");
  }

  isOpen(): boolean {
    return !this.bar.classList.contains("hidden");
  }

  query(): SearchQuery {
    return {
      query: this.input.value,
      isRegex: this.isRegex.checked,
      caseSensitive: this.caseSensitive.checked,
      wholeWord: this.wholeWord.checked,
    };
  }

  setCount(text: string): void {
    this.count.textContent = text;
  }

  setCountTitle(title: string): void {
    this.count.title = title;
  }

  showProgress(percent: number, label: string): void {
    this.progress.show(percent, label);
  }

  hideProgress(): void {
    this.progress.hide();
  }

  bind(search: SearchController): void {
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        search.submit(event.shiftKey);
      } else if (event.key === "Escape") {
        search.close();
      }
    });
    this.input.addEventListener("input", () => search.onQueryTyped());
    byId("nextHit", HTMLButtonElement).addEventListener("click", () => search.navigate("next"));
    byId("prevHit", HTMLButtonElement).addEventListener("click", () => search.navigate("prev"));
    byId("closeSearch", HTMLButtonElement).addEventListener("click", () => search.close());
    for (const option of [this.caseSensitive, this.wholeWord, this.isRegex]) {
      option.addEventListener("change", () => search.run());
    }
  }
}
