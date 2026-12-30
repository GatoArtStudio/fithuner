import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "../../../shared/icons/Icon";
import placeStyles from "./Place.module.css";

interface SidebarItemProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: IconName;
  label: string;
  isCurrent: boolean;
  labelClassName?: string;
}

export function SidebarItem({ icon, label, isCurrent, labelClassName, className, ...buttonProps }: SidebarItemProps) {
  return (
    <button
      type="button"
      className={className ? `${placeStyles.place} ${className}` : placeStyles.place}
      aria-current={isCurrent ? "page" : undefined}
      {...buttonProps}
    >
      <Icon name={icon} />
      <span className={labelClassName}>{label}</span>
    </button>
  );
}
