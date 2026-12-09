import type { ComponentProps } from "react";

type FolioButtonVariant = "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";
type FolioButtonSize = "default" | "xs" | "sm" | "lg" | "icon" | "icon-sm";
type FolioButtonType = "button" | "submit" | "reset";
type WebAwesomeVariant = "neutral" | "brand" | "success" | "warning" | "danger";
type WebAwesomeAppearance = "filled" | "outlined" | "plain";
type WebAwesomeSize = "small" | "medium" | "large";

type WebAwesomeButtonProps = Omit<
  ComponentProps<"wa-button">,
  "appearance" | "variant" | "size" | "type"
> & {
  variant?: FolioButtonVariant;
  size?: FolioButtonSize;
  type?: FolioButtonType;
};

const variantMap: Record<FolioButtonVariant, { variant: WebAwesomeVariant; appearance: WebAwesomeAppearance }> = {
  default: { variant: "brand", appearance: "filled" },
  destructive: { variant: "danger", appearance: "filled" },
  outline: { variant: "neutral", appearance: "outlined" },
  secondary: { variant: "neutral", appearance: "filled" },
  ghost: { variant: "neutral", appearance: "plain" },
  link: { variant: "brand", appearance: "plain" },
};

const sizeMap: Record<FolioButtonSize, WebAwesomeSize> = {
  default: "medium",
  xs: "small",
  sm: "small",
  lg: "large",
  icon: "medium",
  "icon-sm": "small",
};

export function WebAwesomeButton({
  type = "button",
  variant = "default",
  size = "default",
  ...props
}: WebAwesomeButtonProps) {
  const presentation = variantMap[variant];

  return (
    <wa-button
      {...props}
      type={type}
      variant={presentation.variant}
      appearance={presentation.appearance}
      size={sizeMap[size]}
    />
  );
}
