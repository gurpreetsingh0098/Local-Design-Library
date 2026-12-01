import * as React from "react";
import { cn } from "../../lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(function Input({ className, type = "text", ...props }, ref) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        "folio-input",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});