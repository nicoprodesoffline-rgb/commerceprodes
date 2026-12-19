// Surface utilisée de pdfkit ; pas de dépendance de types supplémentaire.
declare module "pdfkit" {
  import { Readable } from "node:stream";
  type TextOptions = { width?: number; height?: number; paragraphGap?: number; lineGap?: number; align?: "left" | "right" | "center"; lineBreak?: boolean; characterSpacing?: number };
  export default class PDFDocument extends Readable {
    constructor(options?: { size?: string; margin?: number; margins?: { top: number; bottom: number; left: number; right: number }; bufferPages?: boolean; compress?: boolean; info?: { Title?: string; CreationDate?: Date; ModDate?: Date } });
    x: number;
    y: number;
    page: { margins: { top: number; bottom: number; left: number; right: number } };
    font(name: string): this;
    fontSize(size: number): this;
    fillColor(color: string): this;
    strokeColor(color: string): this;
    lineWidth(width: number): this;
    text(text: string, options?: TextOptions): this;
    text(text: string, x: number, y: number, options?: TextOptions): this;
    heightOfString(text: string, options?: TextOptions): number;
    moveDown(lines?: number): this;
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    stroke(): this;
    rect(x: number, y: number, w: number, h: number): this;
    fill(color?: string): this;
    save(): this;
    restore(): this;
    addPage(): this;
    switchToPage(n: number): this;
    bufferedPageRange(): { start: number; count: number };
    image(bytes: Buffer, x: number, y: number, options: { fit: [number, number]; align?: string; valign?: string }): this;
    end(): void;
  }
}
