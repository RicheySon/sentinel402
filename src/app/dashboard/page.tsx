import ObservatoryDashboard from "@/components/ObservatoryDashboard";

export const metadata = {
  title: "Observatory — Geton",
  description: "Live vault state, policy and on-chain sandbox flows on Stellar Testnet.",
};

export default function DashboardPage() {
  return <ObservatoryDashboard />;
}
