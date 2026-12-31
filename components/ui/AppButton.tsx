import React from "react";
import { ActivityIndicator, TouchableOpacity, TouchableOpacityProps } from "react-native";
import { AppText } from "@/components/ui/AppText";
import { colors } from "@/constants/theme";

type Variant = "primary" | "tonal" | "ghost" | "destructive";
type Size = "md" | "sm";

interface AppButtonProps extends Omit<TouchableOpacityProps, "onPress"> {
  onPress?: () => void;
  label: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

const VARIANT: Record<Variant, { container: string; text: string; spinner: string; disabled: { container: string; text: string } }> = {
  primary:     { container: "bg-primary",                                text: "text-white",         spinner: colors.text,          disabled: { container: "bg-white/10",                          text: "text-white/40" } },
  tonal:       { container: "bg-primary/15",                             text: "text-secondary",     spinner: colors.secondary,     disabled: { container: "bg-primary/15 opacity-40",             text: "text-secondary" } },
  ghost:       { container: "border border-border",                      text: "text-textSecondary", spinner: colors.textSecondary, disabled: { container: "border border-border opacity-40",      text: "text-textSecondary" } },
  destructive: { container: "border border-overdue/40 bg-overdue/10",    text: "text-overdue",       spinner: colors.overdue,       disabled: { container: "border border-overdue/40 bg-overdue/10 opacity-40", text: "text-overdue" } },
};

const SIZE: Record<Size, { container: string; text: string }> = {
  md: { container: "rounded-xl min-h-[52px] px-4", text: "text-sm" },
  sm: { container: "rounded-full h-7 px-3", text: "text-xs" },
};

export function AppButton({
  label,
  variant = "primary",
  size = "md",
  disabled,
  loading = false,
  className = "",
  ...props
}: AppButtonProps) {
  const v = VARIANT[variant];
  const sz = SIZE[size];
  const isInactive = Boolean(disabled) || loading;
  const container = disabled ? v.disabled.container : v.container;
  const text = disabled ? v.disabled.text : v.text;

  return (
    <TouchableOpacity
      className={`${sz.container} items-center justify-center ${container} ${className}`}
      disabled={isInactive}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isInactive, busy: loading }}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={v.spinner} />
      ) : (
        <AppText variant="body-bold" className={`${sz.text} ${text}`}>{label}</AppText>
      )}
    </TouchableOpacity>
  );
}
