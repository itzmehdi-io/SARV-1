import JsBarcode from "jsbarcode";
import { useEffect, useRef } from "react";
import { cn } from "./ui";

/**
 * Code128 barcode of the card token. Rendering happens in the browser because
 * the encoder needs a DOM node; the rest of the card is server-rendered.
 */
export function Barcode({
  value,
  height = 54,
  width = 1.5,
  className,
}: {
  value: string;
  height?: number;
  width?: number;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      JsBarcode(ref.current, value, {
        format: "CODE128",
        displayValue: false,
        height,
        width,
        margin: 0,
        background: "#ffffff",
        lineColor: "#000000",
      });
    } catch (error) {
      console.error("barcode render failed", error);
    }
  }, [value, height, width]);

  return (
    <svg
      ref={ref}
      role="img"
      aria-label={`بارکد عضویت ${value}`}
      preserveAspectRatio="xMidYMid meet"
      className={cn("h-auto w-full", className)}
    />
  );
}
