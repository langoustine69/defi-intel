import { createAgent } from '@lucid-agents/core';
import { http } from '@lucid-agents/http';
import { createAgentApp } from '@lucid-agents/hono';
import { payments, paymentsFromEnv } from '@lucid-agents/payments';
import { z } from 'zod';

const agent = await createAgent({
  name: 'defi-intel',
  version: '1.0.0',
  description: 'Real-time DeFi intelligence: TVL, yields, chains, and protocol data aggregated from DeFiLlama. Built for AI agents needing normalized cross-chain DeFi data.',
})
  .use(http())
  .use(payments({ config: paymentsFromEnv() }))
  .build();

const { app, addEntrypoint } = await createAgentApp(agent);

// === HELPERS ===
async function fetchJSON(url: string) {
  const response = await fetch(url, {
    headers: { 'Accept': 'application/json' }
  });
  if (!response.ok) throw new Error(`API error: ${response.status}`);
  return response.json();
}

interface Chain {
  name: string;
  gecko_id: string | null;
  tvl: number;
  tokenSymbol: string | null;
  cmcId: string | null;
  chainId: number | null;
}

interface Protocol {
  name: string;
  slug: string;
  tvl: number;
  chain: string;
  chains: string[];
  category: string;
  symbol: string;
  url: string;
  description: string;
  logo: string;
}

interface YieldPool {
  chain: string;
  project: string;
  symbol: string;
  tvlUsd: number;
  apy: number;
  apyBase: number;
  apyReward: number | null;
  pool: string;
  stablecoin: boolean;
  ilRisk: string;
}

// === FREE ENDPOINT ===
addEntrypoint({
  key: 'overview',
  description: 'Free DeFi market overview - top chains by TVL',
  input: z.object({}),
  price: { amount: 0 },
  handler: async () => {
    const chains: Chain[] = await fetchJSON('https://api.llama.fi/v2/chains');
    
    const sorted = chains
      .filter(c => c.tvl > 0)
      .sort((a, b) => b.tvl - a.tvl)
      .slice(0, 10);
    
    const totalTVL = chains.reduce((sum, c) => sum + (c.tvl || 0), 0);
    
    return {
      output: {
        totalTVL: Math.round(totalTVL),
        totalTVLFormatted: `$${(totalTVL / 1e9).toFixed(2)}B`,
        topChains: sorted.map(c => ({
          name: c.name,
          tvl: Math.round(c.tvl),
          tvlFormatted: c.tvl >= 1e9 ? `$${(c.tvl / 1e9).toFixed(2)}B` : `$${(c.tvl / 1e6).toFixed(2)}M`,
          symbol: c.tokenSymbol,
        })),
        chainCount: chains.length,
        fetchedAt: new Date().toISOString(),
        dataSource: 'DeFiLlama (live)',
      },
    };
  },
});

// === PAID ENDPOINT 1: Chain Lookup ($0.001) ===
addEntrypoint({
  key: 'chain',
  description: 'Get detailed info for a specific blockchain',
  input: z.object({
    name: z.string().describe('Chain name (e.g., Ethereum, Arbitrum, Base)'),
  }),
  price: { amount: 1000 },
  handler: async (ctx) => {
    const chains: Chain[] = await fetchJSON('https://api.llama.fi/v2/chains');
    const chain = chains.find(
      c => c.name.toLowerCase() === ctx.input.name.toLowerCase()
    );
    
    if (!chain) {
      const suggestions = chains
        .filter(c => c.name.toLowerCase().includes(ctx.input.name.toLowerCase()))
        .slice(0, 5)
        .map(c => c.name);
      return {
        output: {
          error: 'Chain not found',
          suggestions,
        },
      };
    }
    
    return {
      output: {
        name: chain.name,
        tvl: Math.round(chain.tvl),
        tvlFormatted: chain.tvl >= 1e9 ? `$${(chain.tvl / 1e9).toFixed(2)}B` : `$${(chain.tvl / 1e6).toFixed(2)}M`,
        nativeToken: chain.tokenSymbol,
        geckoId: chain.gecko_id,
        chainId: chain.chainId,
        fetchedAt: new Date().toISOString(),
      },
    };
  },
});

// === PAID ENDPOINT 2: Top Yields ($0.002) ===
addEntrypoint({
  key: 'yields',
  description: 'Find highest APY opportunities across DeFi',
  input: z.object({
    chain: z.string().optional().describe('Filter by chain (optional)'),
    minTvl: z.number().optional().default(100000).describe('Minimum TVL in USD'),
    stableOnly: z.boolean().optional().default(false).describe('Only stablecoin pools'),
    limit: z.number().optional().default(10).describe('Number of results'),
  }),
  price: { amount: 2000 },
  handler: async (ctx) => {
    const data = await fetchJSON('https://yields.llama.fi/pools');
    let pools: YieldPool[] = data.data;
    
    // Apply filters
    pools = pools.filter(p => p.tvlUsd >= ctx.input.minTvl);
    
    if (ctx.input.chain) {
      pools = pools.filter(
        p => p.chain.toLowerCase() === ctx.input.chain!.toLowerCase()
      );
    }
    
    if (ctx.input.stableOnly) {
      pools = pools.filter(p => p.stablecoin);
    }
    
    // Sort by APY and take top results
    const sorted = pools
      .filter(p => p.apy > 0 && p.apy < 1000) // Filter out unrealistic APYs
      .sort((a, b) => b.apy - a.apy)
      .slice(0, ctx.input.limit);
    
    return {
      output: {
        yields: sorted.map(p => ({
          protocol: p.project,
          chain: p.chain,
          pool: p.symbol,
          apy: p.apy.toFixed(2) + '%',
          apyBase: p.apyBase?.toFixed(2) + '%',
          apyReward: p.apyReward ? p.apyReward.toFixed(2) + '%' : null,
          tvl: Math.round(p.tvlUsd),
          tvlFormatted: p.tvlUsd >= 1e6 ? `$${(p.tvlUsd / 1e6).toFixed(2)}M` : `$${(p.tvlUsd / 1e3).toFixed(0)}K`,
          stablecoin: p.stablecoin,
          ilRisk: p.ilRisk,
        })),
        totalPools: pools.length,
        fetchedAt: new Date().toISOString(),
      },
    };
  },
});

// === PAID ENDPOINT 3: Chain Comparison ($0.002) ===
addEntrypoint({
  key: 'compare-chains',
  description: 'Compare TVL and metrics across multiple chains',
  input: z.object({
    chains: z.array(z.string()).min(2).max(10).describe('List of chain names to compare'),
  }),
  price: { amount: 2000 },
  handler: async (ctx) => {
    const allChains: Chain[] = await fetchJSON('https://api.llama.fi/v2/chains');
    
    const results = ctx.input.chains.map(name => {
      const chain = allChains.find(
        c => c.name.toLowerCase() === name.toLowerCase()
      );
      if (!chain) {
        return { name, found: false };
      }
      return {
        name: chain.name,
        found: true,
        tvl: Math.round(chain.tvl),
        tvlFormatted: chain.tvl >= 1e9 ? `$${(chain.tvl / 1e9).toFixed(2)}B` : `$${(chain.tvl / 1e6).toFixed(2)}M`,
        nativeToken: chain.tokenSymbol,
        chainId: chain.chainId,
      };
    });
    
    const found = results.filter(r => r.found);
    const totalTVL = found.reduce((sum, r) => sum + ((r as any).tvl || 0), 0);
    
    return {
      output: {
        comparison: results,
        summary: {
          chainsFound: found.length,
          combinedTVL: totalTVL,
          combinedTVLFormatted: `$${(totalTVL / 1e9).toFixed(2)}B`,
          leader: found.length > 0 ? found.sort((a, b) => ((b as any).tvl || 0) - ((a as any).tvl || 0))[0].name : null,
        },
        fetchedAt: new Date().toISOString(),
      },
    };
  },
});

// === PAID ENDPOINT 4: Protocol Search ($0.003) ===
addEntrypoint({
  key: 'protocol',
  description: 'Get detailed protocol information by name or slug',
  input: z.object({
    query: z.string().describe('Protocol name or slug (e.g., aave, uniswap, lido)'),
  }),
  price: { amount: 3000 },
  handler: async (ctx) => {
    const protocols: Protocol[] = await fetchJSON('https://api.llama.fi/protocols');
    
    const searchTerm = ctx.input.query.toLowerCase();
    const protocol = protocols.find(
      p => p.slug?.toLowerCase() === searchTerm || 
           p.name?.toLowerCase() === searchTerm ||
           p.name?.toLowerCase().includes(searchTerm)
    );
    
    if (!protocol) {
      const suggestions = protocols
        .filter(p => p.name?.toLowerCase().includes(searchTerm) || p.slug?.toLowerCase().includes(searchTerm))
        .slice(0, 5)
        .map(p => ({ name: p.name, slug: p.slug }));
      return {
        output: {
          error: 'Protocol not found',
          suggestions,
        },
      };
    }
    
    return {
      output: {
        name: protocol.name,
        slug: protocol.slug,
        tvl: Math.round(protocol.tvl),
        tvlFormatted: protocol.tvl >= 1e9 ? `$${(protocol.tvl / 1e9).toFixed(2)}B` : `$${(protocol.tvl / 1e6).toFixed(2)}M`,
        category: protocol.category,
        chains: protocol.chains,
        symbol: protocol.symbol,
        url: protocol.url,
        description: protocol.description,
        logo: protocol.logo,
        fetchedAt: new Date().toISOString(),
      },
    };
  },
});

// === PAID ENDPOINT 5: Full DeFi Report ($0.005) ===
addEntrypoint({
  key: 'report',
  description: 'Comprehensive DeFi market report with top chains, protocols, and yields',
  input: z.object({
    chain: z.string().optional().describe('Focus on specific chain (optional)'),
  }),
  price: { amount: 5000 },
  handler: async (ctx) => {
    const [chains, protocols, yieldsData] = await Promise.all([
      fetchJSON('https://api.llama.fi/v2/chains'),
      fetchJSON('https://api.llama.fi/protocols'),
      fetchJSON('https://yields.llama.fi/pools'),
    ]) as [Chain[], Protocol[], { data: YieldPool[] }];
    
    const totalTVL = chains.reduce((sum, c) => sum + (c.tvl || 0), 0);
    
    let filteredProtocols = protocols;
    let filteredYields = yieldsData.data;
    
    if (ctx.input.chain) {
      const chainName = ctx.input.chain.toLowerCase();
      filteredProtocols = protocols.filter(
        p => p.chains?.some(c => c.toLowerCase() === chainName)
      );
      filteredYields = yieldsData.data.filter(
        p => p.chain.toLowerCase() === chainName
      );
    }
    
    const topChains = chains
      .filter(c => c.tvl > 0)
      .sort((a, b) => b.tvl - a.tvl)
      .slice(0, 5)
      .map(c => ({
        name: c.name,
        tvl: Math.round(c.tvl),
        tvlFormatted: c.tvl >= 1e9 ? `$${(c.tvl / 1e9).toFixed(2)}B` : `$${(c.tvl / 1e6).toFixed(2)}M`,
      }));
    
    const topProtocols = filteredProtocols
      .filter(p => p.tvl > 0)
      .sort((a, b) => b.tvl - a.tvl)
      .slice(0, 10)
      .map(p => ({
        name: p.name,
        category: p.category,
        tvl: Math.round(p.tvl),
        tvlFormatted: p.tvl >= 1e9 ? `$${(p.tvl / 1e9).toFixed(2)}B` : `$${(p.tvl / 1e6).toFixed(2)}M`,
        chains: p.chains?.slice(0, 5),
      }));
    
    const topYields = filteredYields
      .filter(p => p.apy > 0 && p.apy < 500 && p.tvlUsd > 1000000)
      .sort((a, b) => b.apy - a.apy)
      .slice(0, 10)
      .map(p => ({
        protocol: p.project,
        chain: p.chain,
        pool: p.symbol,
        apy: p.apy.toFixed(2) + '%',
        tvl: `$${(p.tvlUsd / 1e6).toFixed(2)}M`,
      }));
    
    return {
      output: {
        summary: {
          totalDeFiTVL: Math.round(totalTVL),
          totalTVLFormatted: `$${(totalTVL / 1e9).toFixed(2)}B`,
          totalChains: chains.length,
          totalProtocols: protocols.length,
          focusChain: ctx.input.chain || 'All Chains',
        },
        topChains,
        topProtocols,
        topYields,
        generatedAt: new Date().toISOString(),
        dataSource: 'DeFiLlama (live aggregated)',
      },
    };
  },
});

const port = Number(process.env.PORT ?? 3000);
console.log(`🦞 DeFi Intel Agent running on port ${port}`);

export default { port, fetch: app.fetch };
