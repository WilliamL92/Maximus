# 0021: Ctrl+G opens the editor's own Go to Line

- Status: Accepted (2026-12-16)
- Scope: this repo

## Context

Go to Line runs in the webview: Ctrl+G opens its bar, Enter centers the
line typed and moves the caret there. In VS Code it did not work:

- VS Code passes every key pressed in a webview on to the workbench
  (`did-keydown` in its webview host page), whatever the page did with it.
  The workbench binds Ctrl+G to its own Go to Line (`workbench.action.gotoLine`,
  no `when` clause), which opens at the top of the window, takes the focus
  from the page's bar and can only go to a line of a text editor: the
  digits typed went there.
- Enter in the bar's field moved the caret to the line and gave the focus
  back to the text, then the same key reached the page's own key handler,
  which typed a line break where the caret had just landed. Escape in the
  search field closed the Go to Line bar too, or dropped the selection.

## Decision

1. **`maximus.goToLine` holds Ctrl+G while a Maximus editor is the active
   one** (`package.json`: `activeCustomEditorId == 'maximus.editor'`): an
   extension's binding outranks the workbench's. The command
   (`GoToLineCommand`) gives the keys to that editor's page and posts
   `openGoto`; it is also in the Command Palette.
2. **The page still opens the bar on its own Ctrl+G**, so the bar shows at
   once; `openGoto` arriving while the bar is open only focuses it, and
   what was typed meanwhile stays.
3. **Enter and Escape in a bar's field act on that bar only**: the field
   stops them (`bindFieldKeys`) before the page's key handler or VS Code
   gets them.

## Consequences

- Ctrl+G works from the text, from the Explorer or from a panel while a
  Maximus editor is the active one; VS Code's Go to Line stays as it is
  for every other editor, and in its Go menu.
- With a Maximus editor active, Ctrl+G in the terminal goes to the shell.
- A new key the page wants for itself that the workbench also binds needs
  the same treatment.
