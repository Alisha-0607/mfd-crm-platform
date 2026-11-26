import type { Metadata } from "next";
import { APP_NAME, TAGLINE } from "@/config/brand";
import { Landing } from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: `${APP_NAME} | ${TAGLINE}`,
  description:
    "An AI-native workspace for mutual fund distributors: reconciliation, client memory and a WhatsApp assistant, run by AI agents.",
};

export default function HomePage() {
  return <Landing />;
}
