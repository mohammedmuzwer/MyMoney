import {
  Briefcase,
  Building2,
  Bus,
  ChartCandlestick,
  ChartPie,
  Clapperboard,
  Coins,
  CreditCard,
  Ellipsis,
  Fuel,
  Gift,
  GraduationCap,
  HandCoins,
  HeartPulse,
  House,
  Landmark,
  Laptop,
  Lightbulb,
  Medal,
  Percent,
  PiggyBank,
  Plane,
  Shield,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Store,
  Tv,
  Undo2,
  Users,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { canonicalCategory } from "./categories";
import type { Investment } from "./types";

/**
 * Icons for the built-in categories, by name. A category you made yourself
 * keeps the emoji you gave it.
 */
const ICONS: Record<string, LucideIcon> = {
  // Spending
  Food: Utensils,
  Groceries: ShoppingCart,
  Rent: House,
  Bills: Lightbulb,
  "Mobile recharge": Smartphone,
  Transport: Bus,
  Fuel,
  Shopping: ShoppingBag,
  Health: HeartPulse,
  Education: GraduationCap,
  Entertainment: Clapperboard,
  Travel: Plane,
  Family: Users,
  Other: Ellipsis,
  // Money in
  Salary: Briefcase,
  Freelance: Laptop,
  Business: Store,
  Rental: Building2,
  Interest: Percent,
  Gift,
  Refund: Undo2,
  // Investing
  "Mutual Fund": ChartPie,
  "Share market": ChartCandlestick,
  Gold: Coins,
  Silver: Medal,
  "Insurance plan": ShieldCheck,
  "FD / RD": Landmark,
  "PPF / EPF": PiggyBank,
  // Bills
  "Loan EMI": HandCoins,
  Insurance: Shield,
  Subscription: Tv,
  "Credit card": CreditCard,
};

/** The icon for a built-in category (older names included); none for one you made. */
export const categoryIcon = (name: string): LucideIcon | undefined => ICONS[canonicalCategory(name)];

/** The category each kind of holding is bought under, for its icon and colour. */
export const INVESTMENT_CATEGORY: Record<Investment["type"], string> = {
  mutual_fund: "Mutual Fund",
  stocks: "Share market",
  gold: "Gold",
  silver: "Silver",
  insurance_plan: "Insurance plan",
  fd: "FD / RD",
  other: "Other",
};

/**
 * A category's colour, pulled a little toward the text colour so a small icon
 * stays easy to see: a touch darker on the light theme, lighter on the dark.
 */
export const categoryInk = (color: string) => `color-mix(in srgb, ${color} 78%, var(--text))`;
