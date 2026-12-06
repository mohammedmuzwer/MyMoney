import { createElement, type CSSProperties } from "react";
import { Tag, type LucideIcon } from "lucide-react";
import { categoryIcon, categoryInk } from "../lib/categoryIcons";
import { cx } from "./styles";

type Mark = {
  /** The category's name: a built-in one gets its icon. */
  name: string;
  /** The emoji a category you made was given; shown when there's no built-in icon. */
  emoji?: string;
  /** An icon to show whatever the name. */
  icon?: LucideIcon;
};

/** A category's mark on its own, at `size` pixels: the built-in icon, or the emoji you chose. */
export function CategoryGlyph({ name, emoji, icon, size = 16, className, style }: Mark & { size?: number; className?: string; style?: CSSProperties }) {
  const Icon = icon ?? categoryIcon(name);
  const own = emoji && emoji !== "•" ? emoji : undefined;
  if (!Icon && own) {
    return (
      <span aria-hidden="true" className={cx("inline-block shrink-0 text-center leading-none", className)} style={{ fontSize: size * 0.95, width: size, ...style }}>
        {own}
      </span>
    );
  }
  // The icon is one of a fixed set, picked by name; nothing is made during render.
  return createElement(Icon ?? Tag, { "aria-hidden": true, size, strokeWidth: 2, className: cx("shrink-0", className), style });
}

const TILE = {
  sm: { box: "h-7 w-7 rounded-lg", px: 14 },
  md: { box: "h-9 w-9 rounded-xl", px: 17 },
  lg: { box: "h-10 w-10 rounded-xl", px: 19 },
  xl: { box: "h-11 w-11 rounded-2xl", px: 20 },
};

/** A category's mark on a soft tile of its colour, as in lists of entries. */
export function CategoryIcon({ name, emoji, icon, color, size = "md", className }: Mark & { color?: string; size?: keyof typeof TILE; className?: string }) {
  const tile = TILE[size];
  const c = color || "var(--text-3)";
  return (
    <span
      className={cx("flex shrink-0 items-center justify-center", tile.box, className)}
      style={{ background: `color-mix(in srgb, ${c} 14%, transparent)`, color: categoryInk(c) }}
      aria-hidden="true"
    >
      <CategoryGlyph name={name} emoji={emoji} icon={icon} size={tile.px} />
    </span>
  );
}
