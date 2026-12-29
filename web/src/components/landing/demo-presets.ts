import { Bomb, Gem, Heart, Sparkles, Star, type LucideIcon } from "lucide-react";

export type DemoPalette = {
  background: string;
  surface: string;
  primary: string;
  accent: string;
  danger: string;
  text: string;
  muted: string;
};

export type DemoKind = "good" | "bonus" | "bad";

export type DemoToken = {
  label: string;
  icon: LucideIcon;
};

export type DemoPreset = {
  id: string;
  chip: string;
  prompt: string;
  title: string;
  tagline: string;
  templateLabel: string;
  palette: DemoPalette;
  good: DemoToken;
  bonus: DemoToken;
  bad: DemoToken;
};

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "samosas",
    chip: "Samosas",
    prompt: "A cat catches falling samosas in a basket",
    title: "Samosas in the Sky",
    tagline: "Catch the hot samosas. Let the chilli bombs fall past.",
    templateLabel: "Catcher template",
    palette: {
      background: "#12121B",
      surface: "#1B1B26",
      primary: "#D4FF3F",
      accent: "#FF5A36",
      danger: "#FF4D6D",
      text: "#F5F0E6",
      muted: "#A7A4B8",
    },
    good: { label: "Samosa", icon: Star },
    bonus: { label: "Chutney", icon: Gem },
    bad: { label: "Chilli bomb", icon: Bomb },
  },
  {
    id: "mango",
    chip: "Mangoes",
    prompt: "Collect ripe mangoes falling from a monsoon tree",
    title: "Monsoon Mango Catch",
    tagline: "Ripe mangoes are falling. Save the sweetest ones.",
    templateLabel: "Catcher template",
    palette: {
      background: "#0E1B2B",
      surface: "#14283C",
      primary: "#FFD166",
      accent: "#45D6FF",
      danger: "#FF5A5A",
      text: "#F7F3E9",
      muted: "#9FB3C8",
    },
    good: { label: "Mango", icon: Sparkles },
    bonus: { label: "Golden mango", icon: Gem },
    bad: { label: "Hailstone", icon: Bomb },
  },
  {
    id: "stars",
    chip: "Stars",
    prompt: "Catch glowing stars in a basket before bedtime",
    title: "Bedtime Star Catch",
    tagline: "Scoop up sleepy stars before the moon clocks out.",
    templateLabel: "Catcher template",
    palette: {
      background: "#1B1026",
      surface: "#27173B",
      primary: "#B58CFF",
      accent: "#4EF0A8",
      danger: "#FF6B9A",
      text: "#FFF4DC",
      muted: "#BBA8D9",
    },
    good: { label: "Star", icon: Star },
    bonus: { label: "Dream", icon: Heart },
    bad: { label: "Storm", icon: Bomb },
  },
  {
    id: "socks",
    chip: "Socks",
    prompt: "A clumsy robot catches falling socks with a bucket",
    title: "Robot Sock Rescue",
    tagline: "One robot. One bucket. Far too many socks.",
    templateLabel: "Catcher template",
    palette: {
      background: "#11130D",
      surface: "#1B1F14",
      primary: "#9CFF57",
      accent: "#FFB347",
      danger: "#FF4E4E",
      text: "#F5F0E6",
      muted: "#A9B39A",
    },
    good: { label: "Sock", icon: Heart },
    bonus: { label: "Gold sock", icon: Gem },
    bad: { label: "Sock bomb", icon: Bomb },
  },
];
