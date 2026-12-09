export interface GotoView {
  open(value: string, placeholder: string): void;
  close(): void;
  isOpen(): boolean;
  value(): string;
  setHint(text: string): void;
}
