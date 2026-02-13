#!/usr/bin/env node
/**
 * MCP Server: NEAR NFT Operations
 *
 * Provides Claude with NFT functionality:
 * - Collection info and stats
 * - Ownership lookup
 * - Metadata and attributes
 * - Activity feeds
 * - Mint cost estimation
 *
 * Integrates with Paras, Mintbase, and NEP-171 contracts
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, } from '@modelcontextprotocol/sdk/types.js';
// API Endpoints
const APIS = {
    paras: {
        collections: 'https://api-v2-mainnet.paras.id/collections',
        tokens: 'https://api-v2-mainnet.paras.id/token',
        activity: 'https://api-v2-mainnet.paras.id/activities',
    },
    mintbase: {
        graphql: 'https://graph.mintbase.xyz/mainnet',
    },
    nearRpc: 'https://rpc.mainnet.near.org',
    prices: 'https://api.coingecko.com/api/v3/simple/price',
};
class Cache {
    constructor(ttlMs = 5 * 60 * 1000) {
        this.store = new Map();
        this.ttl = ttlMs;
    }
    get(key) {
        const entry = this.store.get(key);
        if (!entry)
            return null;
        if (Date.now() - entry.timestamp > this.ttl) {
            this.store.delete(key);
            return null;
        }
        return entry.data;
    }
    set(key, data) {
        this.store.set(key, { data, timestamp: Date.now() });
    }
}
class NFTOperationsServer {
    constructor() {
        this.server = new Server({ name: 'near-nft-operations', version: '1.0.0' }, { capabilities: { tools: {} } });
        this.cache = new Cache();
        this.setupHandlers();
    }
    async rpcCall(method, params) {
        const response = await fetch(APIS.nearRpc, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 'nft-ops',
                method,
                params,
            }),
        });
        const data = await response.json();
        if (data.error)
            throw new Error(data.error.message || JSON.stringify(data.error));
        return data.result;
    }
    async mintbaseQuery(query, variables = {}) {
        const response = await fetch(APIS.mintbase.graphql, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'mb-api-key': 'anon', // Mintbase allows anonymous queries
            },
            body: JSON.stringify({ query, variables }),
        });
        const data = await response.json();
        if (data.errors)
            throw new Error(data.errors[0]?.message || 'Mintbase query failed');
        return data.data;
    }
    async callViewMethod(contractId, methodName, args = {}) {
        const argsBase64 = Buffer.from(JSON.stringify(args)).toString('base64');
        const result = await this.rpcCall('query', {
            request_type: 'call_function',
            finality: 'final',
            account_id: contractId,
            method_name: methodName,
            args_base64: argsBase64,
        });
        const decoded = Buffer.from(result.result).toString('utf-8');
        return JSON.parse(decoded);
    }
    async getNearPrice() {
        const cached = this.cache.get('near-price');
        if (cached)
            return cached;
        try {
            const response = await fetch(`${APIS.prices}?ids=near,ethereum,solana&vs_currencies=usd`);
            const data = await response.json();
            this.cache.set('near-price', data.near?.usd || 5);
            this.cache.set('eth-price', data.ethereum?.usd || 3000);
            this.cache.set('sol-price', data.solana?.usd || 150);
            return data.near?.usd || 5;
        }
        catch {
            return 5;
        }
    }
    setupHandlers() {
        this.server.setRequestHandler(ListToolsRequestSchema, async () => {
            const tools = [
                {
                    name: 'get_nft_collection',
                    description: 'Get NFT collection info and stats (total supply, floor price, volume)',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            contract_id: {
                                type: 'string',
                                description: 'NFT contract ID (e.g., "asac.near", "x.paras.near")',
                            },
                        },
                        required: ['contract_id'],
                    },
                },
                {
                    name: 'get_owned_nfts',
                    description: 'List all NFTs owned by a NEAR account',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            account_id: {
                                type: 'string',
                                description: 'NEAR account ID',
                            },
                            limit: {
                                type: 'number',
                                description: 'Max NFTs to return (default: 20)',
                            },
                        },
                        required: ['account_id'],
                    },
                },
                {
                    name: 'get_nft_metadata',
                    description: 'Get full metadata for a specific NFT including attributes, owner, and history',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            contract_id: {
                                type: 'string',
                                description: 'NFT contract ID',
                            },
                            token_id: {
                                type: 'string',
                                description: 'Token ID within the collection',
                            },
                        },
                        required: ['contract_id', 'token_id'],
                    },
                },
                {
                    name: 'search_nfts',
                    description: 'Search NFTs by name, trait, or collection',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            query: {
                                type: 'string',
                                description: 'Search query (name, trait, or keyword)',
                            },
                            collection: {
                                type: 'string',
                                description: 'Filter by collection contract ID (optional)',
                            },
                            limit: {
                                type: 'number',
                                description: 'Max results (default: 10)',
                            },
                        },
                        required: ['query'],
                    },
                },
                {
                    name: 'get_nft_activity',
                    description: 'Get recent NFT activity (sales, listings, transfers)',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            contract_id: {
                                type: 'string',
                                description: 'Filter by collection (optional)',
                            },
                            account_id: {
                                type: 'string',
                                description: 'Filter by account (optional)',
                            },
                            limit: {
                                type: 'number',
                                description: 'Max events (default: 20)',
                            },
                        },
                    },
                },
                {
                    name: 'estimate_mint_cost',
                    description: 'Calculate cost to mint NFTs on NEAR vs Ethereum vs Solana',
                    inputSchema: {
                        type: 'object',
                        properties: {
                            count: {
                                type: 'number',
                                description: 'Number of NFTs to mint',
                            },
                            metadata_size: {
                                type: 'string',
                                enum: ['small', 'medium', 'large'],
                                description: 'Metadata complexity (small: basic, medium: with attributes, large: rich media)',
                            },
                        },
                        required: ['count'],
                    },
                },
            ];
            return { tools };
        });
        this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
            const { name, arguments: args } = request.params;
            try {
                switch (name) {
                    case 'get_nft_collection':
                        return await this.getNftCollection(args);
                    case 'get_owned_nfts':
                        return await this.getOwnedNfts(args);
                    case 'get_nft_metadata':
                        return await this.getNftMetadata(args);
                    case 'search_nfts':
                        return await this.searchNfts(args);
                    case 'get_nft_activity':
                        return await this.getNftActivity(args);
                    case 'estimate_mint_cost':
                        return await this.estimateMintCost(args);
                    default:
                        return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
                }
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return { content: [{ type: 'text', text: `Error: ${message}` }], isError: true };
            }
        });
    }
    async getNftCollection(args) {
        const contractId = args.contract_id;
        // Try Paras API first for collections on Paras
        try {
            const parasRes = await fetch(`${APIS.paras.collections}?collection_id=${contractId}`);
            const parasData = await parasRes.json();
            if (parasData.data?.results?.[0]) {
                const col = parasData.data.results[0];
                const nearPrice = await this.getNearPrice();
                const floorNear = parseFloat(col.floor_price || '0') / 1e24;
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                name: col.collection,
                                contract_id: col.collection_id,
                                platform: 'Paras',
                                stats: {
                                    total_supply: col.total_cards || 'N/A',
                                    floor_price: floorNear > 0 ? `${floorNear.toFixed(2)} NEAR ($${(floorNear * nearPrice).toFixed(2)})` : 'No listings',
                                    total_owners: col.total_owners || 'N/A',
                                    volume: col.volume ? `${(parseFloat(col.volume) / 1e24).toFixed(2)} NEAR` : 'N/A',
                                },
                                description: col.description || null,
                                cover_image: col.cover || null,
                                creator: col.creator_id || null,
                                socials: {
                                    website: col.website || null,
                                    twitter: col.twitter || null,
                                    discord: col.discord || null,
                                },
                                explorer_url: `https://paras.id/collection/${contractId}`,
                            }, null, 2),
                        }],
                };
            }
        }
        catch { /* Try Mintbase next */ }
        // Try Mintbase API
        try {
            const query = `
        query GetCollection($contractId: String!) {
          nft_contracts(where: {id: {_eq: $contractId}}) {
            id
            name
            symbol
            base_uri
            owner_id
          }
          nft_tokens_aggregate(where: {nft_contract_id: {_eq: $contractId}}) {
            aggregate {
              count
            }
          }
          mb_store_minters(where: {nft_contract_id: {_eq: $contractId}}) {
            minter_id
          }
        }
      `;
            const mbData = await this.mintbaseQuery(query, { contractId });
            const contract = mbData.nft_contracts?.[0];
            if (contract) {
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                name: contract.name,
                                contract_id: contractId,
                                platform: 'Mintbase',
                                stats: {
                                    total_supply: mbData.nft_tokens_aggregate?.aggregate?.count || 'N/A',
                                },
                                symbol: contract.symbol || null,
                                base_uri: contract.base_uri || null,
                                owner: contract.owner_id || null,
                                minters: mbData.mb_store_minters?.map((m) => m.minter_id) || [],
                                explorer_url: `https://mintbase.xyz/contract/${contractId}`,
                            }, null, 2),
                        }],
                };
            }
        }
        catch { /* Try direct contract call */ }
        // Fallback: Call NEP-171 contract directly
        try {
            const metadata = await this.callViewMethod(contractId, 'nft_metadata');
            let totalSupply = 'N/A';
            try {
                totalSupply = await this.callViewMethod(contractId, 'nft_total_supply');
            }
            catch { /* Method might not exist */ }
            return {
                content: [{
                        type: 'text',
                        text: JSON.stringify({
                            name: metadata.name,
                            contract_id: contractId,
                            platform: 'Direct Contract (NEP-171)',
                            stats: {
                                total_supply: totalSupply,
                            },
                            symbol: metadata.symbol || null,
                            base_uri: metadata.base_uri || null,
                            icon: metadata.icon || null,
                            spec: metadata.spec || 'nft-1.0.0',
                            note: 'For detailed stats, check if collection is listed on Paras or Mintbase',
                        }, null, 2),
                    }],
            };
        }
        catch (error) {
            throw new Error(`Could not fetch collection data for ${contractId}. Ensure it's a valid NFT contract.`);
        }
    }
    async getOwnedNfts(args) {
        const accountId = args.account_id;
        const limit = Math.min(args.limit || 20, 50);
        // Use Paras API to get owned NFTs
        try {
            const response = await fetch(`${APIS.paras.tokens}?owner_id=${accountId}&__limit=${limit}`);
            const data = await response.json();
            const tokens = data.data?.results || [];
            const nfts = tokens.map((token) => ({
                collection: token.metadata?.collection || token.contract_id,
                contract_id: token.contract_id,
                token_id: token.token_id,
                name: token.metadata?.title || `#${token.token_id}`,
                image: token.metadata?.media || null,
                rarity: token.metadata?.rarity || null,
                price: token.price ? `${(parseFloat(token.price) / 1e24).toFixed(2)} NEAR` : 'Not listed',
            }));
            return {
                content: [{
                        type: 'text',
                        text: JSON.stringify({
                            account_id: accountId,
                            nft_count: nfts.length,
                            nfts,
                            note: nfts.length === 0
                                ? 'No NFTs found via Paras. Account may hold NFTs from other platforms.'
                                : `Showing ${nfts.length} NFTs from Paras marketplace`,
                        }, null, 2),
                    }],
            };
        }
        catch (error) {
            throw new Error(`Failed to fetch NFTs for ${accountId}`);
        }
    }
    async getNftMetadata(args) {
        const { contract_id, token_id } = args;
        // Helper to fetch transfer history from Paras
        const fetchHistory = async () => {
            try {
                const historyRes = await fetch(`${APIS.paras.activity}?contract_id=${contract_id}&token_id=${token_id}&__limit=10`);
                const historyData = await historyRes.json();
                return (historyData.data?.results || []).map((act) => ({
                    type: act.type,
                    from: act.from,
                    to: act.to,
                    price: act.price ? `${(parseFloat(act.price) / 1e24).toFixed(2)} NEAR` : null,
                    timestamp: act.issued_at ? new Date(parseInt(act.issued_at)).toISOString() : null,
                }));
            }
            catch {
                return [];
            }
        };
        // Try Paras first
        try {
            const response = await fetch(`${APIS.paras.tokens}?contract_id=${contract_id}&token_id=${token_id}`);
            const data = await response.json();
            const token = data.data?.results?.[0];
            if (token) {
                const nearPrice = await this.getNearPrice();
                const history = await fetchHistory();
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                contract_id,
                                token_id,
                                platform: 'Paras',
                                title: token.metadata?.title || `#${token_id}`,
                                description: token.metadata?.description || null,
                                media: token.metadata?.media || null,
                                owner: token.owner_id,
                                creator: token.metadata?.creator_id || null,
                                royalty: token.royalty ? `${(Object.values(token.royalty)[0] / 100)}%` : null,
                                attributes: token.metadata?.attributes || [],
                                copies: token.metadata?.copies || 1,
                                price: token.price
                                    ? {
                                        near: `${(parseFloat(token.price) / 1e24).toFixed(2)} NEAR`,
                                        usd: `$${((parseFloat(token.price) / 1e24) * nearPrice).toFixed(2)}`,
                                    }
                                    : null,
                                listing_status: token.price ? 'Listed for sale' : 'Not listed',
                                history: history.length > 0 ? history : 'No transfer history available',
                                explorer_url: `https://paras.id/token/${contract_id}::${token_id}`,
                            }, null, 2),
                        }],
                };
            }
        }
        catch { /* Try Mintbase */ }
        // Try Mintbase
        try {
            const query = `
        query GetNFT($contractId: String!, $tokenId: String!) {
          nft_tokens(where: {nft_contract_id: {_eq: $contractId}, token_id: {_eq: $tokenId}}) {
            token_id
            owner
            metadata
            minted_timestamp
            burned_timestamp
          }
          nft_activities(
            where: {nft_contract_id: {_eq: $contractId}, token_id: {_eq: $tokenId}}
            order_by: {timestamp: desc}
            limit: 10
          ) {
            kind
            action_sender
            action_receiver
            price
            timestamp
          }
        }
      `;
            const mbData = await this.mintbaseQuery(query, { contractId: contract_id, tokenId: token_id });
            const mbToken = mbData.nft_tokens?.[0];
            if (mbToken) {
                const history = (mbData.nft_activities || []).map((act) => ({
                    type: act.kind,
                    from: act.action_sender,
                    to: act.action_receiver,
                    price: act.price ? `${(parseFloat(act.price) / 1e24).toFixed(2)} NEAR` : null,
                    timestamp: act.timestamp,
                }));
                return {
                    content: [{
                            type: 'text',
                            text: JSON.stringify({
                                contract_id,
                                token_id,
                                platform: 'Mintbase',
                                owner: mbToken.owner,
                                metadata: mbToken.metadata,
                                minted_at: mbToken.minted_timestamp,
                                burned: mbToken.burned_timestamp ? true : false,
                                history: history.length > 0 ? history : 'No transfer history available',
                                explorer_url: `https://mintbase.xyz/token/${contract_id}/${token_id}`,
                            }, null, 2),
                        }],
                };
            }
        }
        catch { /* Try direct contract */ }
        // Fallback: NEP-171 direct call
        try {
            const tokenData = await this.callViewMethod(contract_id, 'nft_token', { token_id });
            if (!tokenData) {
                throw new Error('Token not found');
            }
            // Try to get history from Paras even for direct contract
            const history = await fetchHistory();
            return {
                content: [{
                        type: 'text',
                        text: JSON.stringify({
                            contract_id,
                            token_id,
                            platform: 'Direct Contract (NEP-171)',
                            title: tokenData.metadata?.title || `#${token_id}`,
                            description: tokenData.metadata?.description || null,
                            media: tokenData.metadata?.media || null,
                            reference: tokenData.metadata?.reference || null,
                            owner: tokenData.owner_id,
                            approved_account_ids: tokenData.approved_account_ids || {},
                            history: history.length > 0 ? history : 'History requires marketplace indexer',
                        }, null, 2),
                    }],
            };
        }
        catch (error) {
            throw new Error(`Token ${token_id} not found in contract ${contract_id}`);
        }
    }
    async searchNfts(args) {
        const { query, collection, limit = 10 } = args;
        // Search via Paras
        let url = `${APIS.paras.tokens}?search=${encodeURIComponent(query)}&__limit=${Math.min(limit, 25)}`;
        if (collection) {
            url += `&collection_id=${collection}`;
        }
        const response = await fetch(url);
        const data = await response.json();
        const tokens = data.data?.results || [];
        const results = tokens.map((token) => ({
            collection: token.metadata?.collection || token.contract_id,
            contract_id: token.contract_id,
            token_id: token.token_id,
            name: token.metadata?.title || `#${token.token_id}`,
            image: token.metadata?.media || null,
            owner: token.owner_id,
            price: token.price ? `${(parseFloat(token.price) / 1e24).toFixed(2)} NEAR` : null,
        }));
        return {
            content: [{
                    type: 'text',
                    text: JSON.stringify({
                        query,
                        collection_filter: collection || null,
                        results_count: results.length,
                        results,
                        note: results.length === 0
                            ? 'No NFTs found matching your search on Paras'
                            : 'Results from Paras marketplace',
                    }, null, 2),
                }],
        };
    }
    async getNftActivity(args) {
        const { contract_id, account_id, limit = 20 } = args;
        let url = `${APIS.paras.activity}?__limit=${Math.min(limit, 50)}`;
        if (contract_id) {
            url += `&collection_id=${contract_id}`;
        }
        if (account_id) {
            url += `&account_id=${account_id}`;
        }
        const response = await fetch(url);
        const data = await response.json();
        const activities = data.data?.results || [];
        const events = activities.map((act) => {
            const nearAmount = act.price ? (parseFloat(act.price) / 1e24).toFixed(2) : null;
            return {
                type: act.type, // buy, listing, transfer, etc.
                timestamp: act.issued_at ? new Date(parseInt(act.issued_at)).toISOString() : null,
                collection: act.metadata?.collection || act.contract_id,
                token_id: act.token_id,
                token_name: act.metadata?.title || `#${act.token_id}`,
                from: act.from,
                to: act.to,
                price: nearAmount ? `${nearAmount} NEAR` : null,
            };
        });
        return {
            content: [{
                    type: 'text',
                    text: JSON.stringify({
                        filters: {
                            contract_id: contract_id || null,
                            account_id: account_id || null,
                        },
                        event_count: events.length,
                        events,
                    }, null, 2),
                }],
        };
    }
    async estimateMintCost(args) {
        const { count, metadata_size = 'medium' } = args;
        // Get current gas prices
        const nearPrice = await this.getNearPrice();
        const ethPrice = this.cache.get('eth-price') || 3000;
        const solPrice = this.cache.get('sol-price') || 150;
        // Storage costs per NFT (in bytes -> NEAR)
        const storageCosts = {
            small: 500, // ~0.005 NEAR
            medium: 2000, // ~0.02 NEAR
            large: 5000, // ~0.05 NEAR
        };
        const storageBytes = storageCosts[metadata_size];
        const nearStorageCostPerNft = storageBytes * 0.00001; // 0.00001 NEAR per byte
        const nearGasCostPerNft = 0.001; // ~0.001 NEAR gas per mint
        const nearTotalPerNft = nearStorageCostPerNft + nearGasCostPerNft;
        const nearTotal = nearTotalPerNft * count;
        // Ethereum estimates (ERC-721)
        const ethGasPerMint = metadata_size === 'large' ? 150000 : metadata_size === 'medium' ? 100000 : 80000;
        const ethGasPriceGwei = 30; // Average
        const ethCostPerMint = (ethGasPerMint * ethGasPriceGwei * 1e-9);
        const ethTotal = ethCostPerMint * count;
        // Solana estimates (Metaplex)
        const solCostPerMint = metadata_size === 'large' ? 0.015 : metadata_size === 'medium' ? 0.01 : 0.005;
        const solTotal = solCostPerMint * count;
        // Calculate USD values
        const nearUsd = nearTotal * nearPrice;
        const ethUsd = ethTotal * ethPrice;
        const solUsd = solTotal * solPrice;
        // Savings
        const ethSavings = ((ethUsd - nearUsd) / ethUsd * 100).toFixed(1);
        const solSavings = ((solUsd - nearUsd) / solUsd * 100).toFixed(1);
        return {
            content: [{
                    type: 'text',
                    text: JSON.stringify({
                        minting_parameters: {
                            nft_count: count,
                            metadata_size,
                        },
                        cost_comparison: {
                            near: {
                                total: `${nearTotal.toFixed(4)} NEAR`,
                                usd: `$${nearUsd.toFixed(2)}`,
                                per_nft: `${nearTotalPerNft.toFixed(4)} NEAR`,
                                breakdown: {
                                    storage: `${(nearStorageCostPerNft * count).toFixed(4)} NEAR`,
                                    gas: `${(nearGasCostPerNft * count).toFixed(4)} NEAR`,
                                },
                            },
                            ethereum: {
                                total: `${ethTotal.toFixed(6)} ETH`,
                                usd: `$${ethUsd.toFixed(2)}`,
                                per_nft: `${ethCostPerMint.toFixed(6)} ETH`,
                                note: 'Based on 30 gwei gas price',
                            },
                            solana: {
                                total: `${solTotal.toFixed(4)} SOL`,
                                usd: `$${solUsd.toFixed(2)}`,
                                per_nft: `${solCostPerMint.toFixed(4)} SOL`,
                                note: 'Based on Metaplex standard',
                            },
                        },
                        savings_with_near: {
                            vs_ethereum: `${ethSavings}% cheaper`,
                            vs_solana: parseFloat(solSavings) > 0 ? `${solSavings}% cheaper` : `${Math.abs(parseFloat(solSavings)).toFixed(1)}% more expensive`,
                        },
                        recommendation: nearUsd < ethUsd && nearUsd < solUsd
                            ? 'NEAR offers the best value for this mint operation'
                            : 'Consider network features and ecosystem when choosing',
                        prices_used: {
                            near: `$${nearPrice.toFixed(2)}`,
                            ethereum: `$${ethPrice.toFixed(2)}`,
                            solana: `$${solPrice.toFixed(2)}`,
                        },
                    }, null, 2),
                }],
        };
    }
    async run() {
        const transport = new StdioServerTransport();
        await this.server.connect(transport);
        console.error('NEAR NFT Operations MCP server running on stdio');
    }
}
const server = new NFTOperationsServer();
server.run().catch(console.error);
