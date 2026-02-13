# MCP Server: NEAR NFT Operations

An MCP (Model Context Protocol) server for NEAR NFT functionality. Browse collections, check ownership, view metadata, track activity, and compare minting costs across chains.

## Features

- **Collection Stats**: Total supply, floor price, volume, holders
- **Ownership Lookup**: All NFTs owned by an account
- **NFT Metadata**: Full details including attributes and history
- **Search**: Find NFTs by name, trait, or collection
- **Activity Feed**: Sales, listings, transfers
- **Mint Cost Calculator**: Compare NEAR vs ETH vs Solana costs

## Supported Platforms

- **Paras** - Primary integration for marketplace data
- **Mintbase** - Collection support
- **Any NEP-171 Contract** - Direct contract calls

## Installation

```bash
npm install @near-mcp/nft-operations
```

Or run directly:

```bash
npx @near-mcp/nft-operations
```

## Claude Desktop Configuration

```json
{
  "mcpServers": {
    "near-nft": {
      "command": "npx",
      "args": ["@near-mcp/nft-operations"]
    }
  }
}
```

## Available Tools

### 1. `get_nft_collection`

Get collection info and marketplace stats.

**Example Conversation:**
```
User: Tell me about the ASAC NFT collection
Claude: [uses get_nft_collection with contract_id="asac.near"]

ASAC Collection:
- Total Supply: 2,222 NFTs
- Floor Price: 8.5 NEAR ($42.50)
- Total Owners: 1,543
- Volume: 45,320 NEAR all-time
- Creator: asac.near
```

**Input:**
```json
{
  "contract_id": "asac.near"
}
```

### 2. `get_owned_nfts`

List all NFTs owned by a NEAR account.

**Example Conversation:**
```
User: What NFTs does whale.near own?
Claude: [uses get_owned_nfts]

whale.near owns 47 NFTs:
1. Antisocial Ape Club #1234 - Listed for 12 NEAR
2. NEARKong #567 - Not listed
3. Paras Comic #89 - Listed for 3.5 NEAR
...
```

**Input:**
```json
{
  "account_id": "whale.near",
  "limit": 20
}
```

### 3. `get_nft_metadata`

Get full metadata for a specific NFT.

**Example Conversation:**
```
User: Show me details for ASAC #42
Claude: [uses get_nft_metadata]

ASAC #42:
- Owner: collector.near
- Attributes: Background: Blue, Fur: Gold, Eyes: Laser
- Copies: 1 of 1
- Listed: Yes - 25 NEAR ($125)
- Royalty: 5%
```

**Input:**
```json
{
  "contract_id": "asac.near",
  "token_id": "42"
}
```

### 4. `search_nfts`

Search NFTs by name, trait, or keyword.

**Example:**
```json
{
  "query": "gold fur",
  "collection": "asac.near",
  "limit": 10
}
```

### 5. `get_nft_activity`

Get recent NFT activity (sales, listings, transfers).

**Example Conversation:**
```
User: Show me recent ASAC sales
Claude: [uses get_nft_activity]

Recent ASAC Activity:
1. [2 hours ago] SALE: #1234 sold for 15 NEAR
2. [5 hours ago] LISTING: #567 listed for 12 NEAR
3. [1 day ago] TRANSFER: #89 transferred to new.near
```

**Input:**
```json
{
  "contract_id": "asac.near",
  "limit": 20
}
```

### 6. `estimate_mint_cost`

Compare NFT minting costs across chains.

**Example Conversation:**
```
User: How much would it cost to mint 100 NFTs on NEAR vs Ethereum?
Claude: [uses estimate_mint_cost]

Minting 100 NFTs with medium metadata:

| Chain | Cost | USD |
|-------|------|-----|
| NEAR | 2.1 NEAR | $10.50 |
| Ethereum | 0.3 ETH | $900 |
| Solana | 1.0 SOL | $150 |

NEAR is 98.8% cheaper than Ethereum!
```

**Input:**
```json
{
  "count": 100,
  "metadata_size": "medium"
}
```

## Data Sources

- **Paras API**: NFT marketplace data, sales, listings
- **NEAR RPC**: Direct NEP-171 contract calls
- **CoinGecko**: Price feeds for USD conversions

## Development

```bash
npm install --include=dev
npm run build
npm start
```

## License

MIT
