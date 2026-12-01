import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

const buttonVariants = cva("folio-button", {
  variants: {
    variant: {
      default: "folio-button--default",
      destructive: "folio-button--destructive",
      outline: "folio-button--outline",
      secondary: "folio-button--secondary",
      ghost: "folio-button--ghost",
      link: "folio-button--link",
    },
    size: {
      default: "folio-button--default-size",
      xs: "folio-button--xs",
      sm: "folio-button--sm",
      lg: "folio-button--lg",
      icon: "folio-button--icon",
      "icon-sm": "folio-button--icon-sm",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return (
    <button
      data-slot="button"
      data-variant={variant || "default"}
      data-size={size || "default"}
      className={cn(buttonVariants({ variant, size }), className)}
      type={type}
      {...props}
    />
  );
}