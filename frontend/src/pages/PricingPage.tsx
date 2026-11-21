import { Seo, breadcrumbJsonLd } from "@/components/seo/Seo";
import { Pricing } from "@/components/home/Pricing";
import { FAQ } from "@/components/home/Sections";
import { PLANS, SITE } from "@/config/site";

export default function PricingPage() {
  return (
    <div className="pt-12">
      <Seo
        title={`Genjutsu AI Pricing — Plans from $${PLANS[0].monthly}/mo | ${SITE.name}`}
        description={`Genjutsu AI pricing: plans from $${PLANS[0].monthly}/month for all seven video modes — motion transfer, swaps and restyle. HD included, 20% off yearly.`}
        path="/pricing"
        jsonLd={breadcrumbJsonLd([["Pricing", "/pricing"]])}
      />
      <section className="mx-auto max-w-[1320px] px-4 pt-10 sm:px-6">
        <p className="eyebrow">Pricing</p>
        <h1 className="mt-4 font-display text-3xl font-black leading-tight sm:text-5xl">Genjutsu AI pricing</h1>
      </section>
      <Pricing />
      <FAQ />
    </div>
  );
}
