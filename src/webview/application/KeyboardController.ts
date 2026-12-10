import { shortcutOf } from "../domain/shortcuts";
import { CaretController } from "./CaretController";
import { GotoController } from "./GotoController";
import { KeyPress, NavigationKeys } from "./NavigationKeys";
import { NextMatchController } from "./NextMatchController";
import { SaveController } from "./SaveController";
import { SearchController } from "./SearchController";

export interface KeyboardParts {
  readonly search: SearchController;
  readonly goto: GotoController;
  readonly save: SaveController;
  readonly caret: CaretController;
  readonly navigation: NavigationKeys;
  readonly nextMatch: NextMatchController;
}

/** Every key press of the page: shortcuts first, then Escape for an open
 *  bar or the carets Ctrl+D added, then the text. */
export class KeyboardController {
  constructor(private readonly parts: KeyboardParts) {}

  /** True when the key was used: the caller prevents its default. */
  onKeyDown(press: KeyPress, inTextField: boolean): boolean {
    const { search, goto, save, caret, nextMatch } = this.parts;
    switch (shortcutOf(press.key, press.ctrlKey || press.metaKey, press.shiftKey)) {
      case "findReplace":
        search.open(true);
        return true;
      case "find":
        search.open(false);
        return true;
      case "goto":
        goto.open();
        return true;
      case "save":
        save.request();
        return true;
      case "selectAll":
        // Select All in a field selects the field's text.
        return !inTextField && caret.selectAll();
      case "addNextMatch":
        return !inTextField && nextMatch.addNext();
      case "selectLine":
        return !inTextField && caret.selectLines();
      default:
        return this.onOtherKey(press, inTextField);
    }
  }

  private onOtherKey(press: KeyPress, inTextField: boolean): boolean {
    const { search, goto, navigation, caret, nextMatch } = this.parts;
    if (press.key === "Escape" && search.isOpen()) search.close();
    else if (press.key === "Escape" && goto.isOpen()) goto.close();
    else if (press.key === "Escape" && !inTextField) {
      nextMatch.cancel();
      return caret.collapse();
    } else return navigation.onKey(press, inTextField);
    return false;
  }
}
