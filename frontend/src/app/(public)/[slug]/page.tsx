import Link from "next/link"
import { pageService } from "@/lib/api"
import HeroBlock from "@/components/blocks/HeroBlock"
import FeaturesBlock from "@/components/blocks/FeaturesBlock"
import ContentBlock from "@/components/blocks/ContentBlock"
import { notFound } from "next/navigation"

function CtaBlock({ title = "", buttonText = "Learn More", buttonLink = "/contact" }: any) {
    const safeLink = typeof buttonLink === "string" && buttonLink.startsWith("/") && !buttonLink.startsWith("//")
        ? buttonLink
        : "/contact"
    return (
        <section className="py-16 px-6 bg-primary text-white text-center">
            <div className="max-w-3xl mx-auto space-y-6">
                <h2 className="text-3xl font-heading font-bold">{title}</h2>
                <Link
                    href={safeLink}
                    className="inline-block px-8 py-3 bg-gold-500 text-primary font-bold rounded-xl hover:opacity-90 transition-opacity"
                >
                    {buttonText}
                </Link>
            </div>
        </section>
    )
}

const BLOCK_COMPONENTS: Record<string, any> = {
    hero: HeroBlock,
    features: FeaturesBlock,
    content: ContentBlock,
    cta: CtaBlock,
}

export default async function DynamicPage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    let pageData: any = null

    try {
        const res = await pageService.getBySlug(slug)
        pageData = res.data?.data || null
    } catch {
        pageData = null
    }

    if (!pageData || pageData.status !== "Published") {
        notFound()
    }

    const blocks = Array.isArray(pageData.blocks) ? pageData.blocks : []

    return (
        <main className="min-h-screen">
            {blocks.map((block: any, i: number) => {
                const Component = BLOCK_COMPONENTS[block.type]
                if (!Component) return null
                return <Component key={block.id || i} {...(block.defaultProps || block.props || {})} />
            })}

            {blocks.length === 0 && (
                <div className="py-32 text-center px-6">
                    <h1 className="text-3xl font-heading font-bold text-primary">{pageData.title}</h1>
                    <p className="text-slate-500 mt-3">No published sections are available on this page yet.</p>
                </div>
            )}
        </main>
    )
}
