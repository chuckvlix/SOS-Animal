export type IconName =
  | "home"
  | "sos"
  | "map"
  | "paw"
  | "health"
  | "legal"
  | "education"
  | "cases"
  | "info"
  | "menu"
  | "shield"
  | "check"
  | "arrow-right"
  | "share"
  | "copy"
  | "close"
  | "phone"
  | "globe"
  | "mail";

export type AccentTone = "primary" | "secondary" | "sos";

export interface NavItem {
  readonly label: string;
  readonly desktopLabel?: string;
  readonly mobileLabel: string;
  readonly href: string;
  readonly icon: IconName;
  readonly isSos?: boolean;
}

export interface HeroAction {
  readonly label: string;
  readonly href: string;
}

export interface StockImageAsset {
  readonly src: string;
  readonly srcSet?: string;
  readonly sizes?: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
}

export interface HeroContent {
  readonly titleStart: string;
  readonly titleHighlight: string;
  readonly description: string;
  readonly primaryCta: HeroAction;
  readonly secondaryCta: HeroAction;
  readonly image: StockImageAsset;
}

export interface ClosingCtaContent {
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly shareLabel: string;
  readonly image: StockImageAsset;
}

export interface ProcessStep {
  readonly stepNumber: string;
  readonly title: string;
  readonly description: string;
  readonly icon: IconName;
  readonly accent: AccentTone;
}

export interface CommunityHighlight {
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly ctaLabel: string;
  readonly image: StockImageAsset;
}

export interface FooterLink {
  readonly label: string;
  readonly href: string;
}

export interface FooterLinkGroup {
  readonly title: string;
  readonly links: readonly FooterLink[];
}
