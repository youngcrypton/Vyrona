import { ENV } from '@/config/env'

export interface AttributionDTO {
  label: string
  url: string
  source: 'coingecko' | 'geckoterminal'
}

export interface SolanaHolderBuckets {
  top_10: number | null
  '11_20': number | null
  '21_40': number | null
  rest: number | null
}

export interface VyronaSafetyHeuristic {
  tier: 'low_risk' | 'caution' | 'high_risk' | 'rwa_regulated'
  label: string
  disclaimer: string
  flags: string[]
  isUnvettedMetadata: boolean
}

export interface TokenCardSnapshot {
  assetType: 'solana_token' | 'rwa'
  id: string
  tokenAddress: string | null
  poolAddress: string | null
  name: string
  symbol: string
  priceUsd: number | null
  change24hPct: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  marketCapUsd: number | null
  gtScore: number | null
  isRwa: boolean
  isNsfw: boolean
  gtVerified: boolean
  coingeckoCoinId: string | null
  mintAuthorityActive: boolean
  freezeAuthorityActive: boolean
  holderBuckets: SolanaHolderBuckets | null
  sparkline7d: number[]
  imageUrl: string | null
  heuristic: VyronaSafetyHeuristic
  attribution: AttributionDTO
  updatedAt: string
}

export interface TokenTimeframeMetrics {
  m5: number | null
  m15: number | null
  h1: number | null
  h6: number | null
  h24: number | null
}

export interface TokenTxWindow {
  buys: number
  sells: number
  buyers: number
  sellers: number
}

export interface TokenFundamentals {
  marketCapRank: number | null
  high24hUsd: number | null
  low24hUsd: number | null
  athUsd: number | null
  athChangePct: number | null
  athDate: string | null
  atlUsd: number | null
  atlChangePct: number | null
  circulatingSupply: number | null
  totalSupply: number | null
  maxSupply: number | null
  change7dPct: number | null
  change30dPct: number | null
  change1yPct: number | null
}

export interface TokenTradeItem {
  id: string
  kind: 'buy' | 'sell'
  volumeUsd: number | null
  priceUsd: number | null
  dex: string | null
  txHash: string
  blockTimestamp: string
}

export interface RwaTokenVariant {
  id: string
  name: string
  symbol: string
  issuerId: string | null
  issuerName: string | null
  chains: string[]
  solanaAddress: string | null
}

export interface RwaTickerItem {
  marketName: string
  marketIdentifier: string | null
  marketLogo: string | null
  pair: string
  priceUsd: number | null
  volume24hUsd: number | null
  spreadPct: number | null
  costToMoveUpUsd: number | null
  costToMoveDownUsd: number | null
  tradeUrl: string | null
  lastTradedAt: string | null
}

export interface TokenIntelResponse extends TokenCardSnapshot {
  fdvUsd: number | null
  holdersCount: number | null
  topHolders: Array<{
    rank: number
    address: string
    percentage: number | null
    valueUsd: number | null
    label: string | null
  }>
  gtScoreDetails?: {
    pool?: number
    transaction?: number
    creation?: number
    holders?: number
    info?: number
  } | null
  poolName?: string | null
  poolDex?: string | null
  poolCreatedAt?: string | null
  priceChanges?: TokenTimeframeMetrics
  volumes?: TokenTimeframeMetrics
  transactions?: { h1: TokenTxWindow | null; h24: TokenTxWindow | null }
  developerHoldingPct?: number | null
  launchpadDetails?: {
    completed: boolean
    completedAt: string | null
    graduationPercentage: number | null
  } | null
  description?: string | null
  categories?: string[]
  links?: {
    website: string | null
    twitter: string | null
    discord: string | null
    solscan: string | null
  }
  fundamentals?: TokenFundamentals | null
  trades?: TokenTradeItem[]
  rwaAssetType?: string
  high24hUsd?: number | null
  low24hUsd?: number | null
  priceChange24hUsd?: number | null
  marketCapChange24hPct?: number | null
  rwaPriceChanges?: {
    h1: number | null
    h24: number | null
    d7: number | null
    d14: number | null
    d30: number | null
    d200: number | null
    y1: number | null
  } | null
  perpsMarketData?: {
    openInterest24hUsd: number | null
    volume24hUsd: number | null
  } | null
  rwaTokens?: RwaTokenVariant[]
  rwaTickers?: RwaTickerItem[]
}

export interface TokenOhlcvResponse {
  address: string
  timeframe: 'day' | 'hour' | 'minute' | 'second'
  aggregate: string
  candles: Array<{
    ts: number
    open: number
    high: number
    low: number
    close: number
    volume: number
  }>
  closes: number[]
  attribution: AttributionDTO
}

export interface LiquidityEventsResponse {
  poolAddress: string
  lpDrainWarning: boolean
  recentRemoveCount: number
  totalRecentRemovedUsd: number
  events: Array<{
    id: string
    kind: 'add' | 'remove'
    volumeUsd: number | null
    blockTimestamp: string
    txHash: string
  }>
  attribution: AttributionDTO
}

export interface PulsePoolItem {
  poolAddress: string
  poolName: string
  tokenAddress: string
  name: string
  symbol: string
  priceUsd: number | null
  change24hPct: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  fdvUsd: number | null
  marketCapUsd: number | null
  imageUrl: string | null
  coingeckoCoinId: string | null
  poolCreatedAt: string
}

export interface RwaMarketItem {
  id: string
  name: string
  symbol: string
  rwaAssetType: string
  priceUsd: number | null
  change24hPct: number | null
  volume24hUsd: number | null
  marketCapUsd: number | null
  sparkline7d: number[]
  imageUrl: string | null
  isRwa: true
  heuristic: VyronaSafetyHeuristic
}

export interface GroupedSearchTokenItem {
  tokenAddress: string
  poolAddress: string
  name: string
  symbol: string
  priceUsd: number | null
  change24hPct: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  imageUrl: string | null
  coingeckoCoinId: string | null
  isVerified: boolean
  isWrapped: boolean
  poolCount: number
  pools: Array<{
    poolAddress: string
    pair: string
    dex: string
    priceUsd: number | null
    change24hPct: number | null
    liquidityUsd: number | null
    volume24hUsd: number | null
    poolCreatedAt: string
  }>
}

export interface SearchMarketPoolItem {
  poolAddress: string
  pair: string
  dex: string
  tokenAddress: string
  name: string
  symbol: string
  priceUsd: number | null
  change24hPct: number | null
  liquidityUsd: number | null
  volume24hUsd: number | null
  poolCreatedAt: string
  imageUrl: string | null
  isVerified: boolean
  isWrapped: boolean
}

export interface SearchAssetsResponse {
  query: string
  tokens?: GroupedSearchTokenItem[]
  markets?: SearchMarketPoolItem[]
  solanaTokens: Array<{
    tokenAddress: string
    poolAddress: string
    name: string
    symbol: string
    priceUsd: number | null
    liquidityUsd: number | null
    imageUrl: string | null
  }>
  rwas: Array<{
    id: string
    name: string
    symbol: string
    assetType: string
    priceUsd: number | null
    change24hPct: number | null
    imageUrl: string | null
  }>
  filteredSpoofCount?: number
  updatedAt?: string
  attribution: AttributionDTO
}

export interface SolanaDiscoverPoolItem extends PulsePoolItem {
  dex: string
}

export interface SolanaDiscoverCoinItem {
  id: string
  tokenAddress: string
  name: string
  symbol: string
  priceUsd: number | null
  change24hPct: number | null
  marketCapUsd: number | null
  fdvUsd: number | null
  volume24hUsd: number | null
  marketCapRank: number | null
  imageUrl: string | null
}

export interface SolanaDiscoverParams {
  mode: 'pools' | 'coins'
  dex?: 'all' | 'raydium' | 'orca' | 'meteora' | 'pumpswap'
  minLiquidity?: number
  minMarketCap?: number
  minVolume?: number
  sort?: string
  goodGtScore?: boolean
  page?: number
}

export interface SolanaDiscoverResponse {
  mode: 'pools' | 'coins'
  page: number
  hasMore: boolean
  items: SolanaDiscoverPoolItem[] | SolanaDiscoverCoinItem[]
  updatedAt: string
  attribution: AttributionDTO
}

export interface SkrSnapshot {
  mint: string
  name: string
  symbol: string
  priceUsd: number | null
  change24hPct: number | null
  volume24hUsd: number | null
  fdvUsd: number | null
  marketCapUsd: number | null
  totalReserveUsd: number | null
  gtScore: number | null
  imageUrl: string | null
  updatedAt: string
  attribution: AttributionDTO
}

export interface VyronaUser {
  walletAddress: string
  skrDomain: string | null
  hasSgt: boolean
  sgtVerifiedAt: string | null
  displayName: string | null
  bio?: string | null
  avatarUrl: string | null
  pnlOptIn: boolean
  readReceiptsEnabled?: boolean
  lastSeenEnabled?: boolean
  lastSeenAt?: string | null
}

export interface SearchUserDTO {
  walletAddress: string
  displayName: string | null
  skrDomain: string | null
  avatarUrl: string | null
  hasSgt: boolean
}

export interface SiwsChallengeResponse {
  nonce: string
  domain: string
  statement: string
  uri: string
  issuedAt: string
  expirationTime: string
  chainId: 'solana:mainnet' | 'solana:devnet'
  version: '1'
}

export interface MemberPermissionsDTO {
  canPost: boolean
  canPin: boolean
  canCreatePolls: boolean
  canInvite: boolean
  canManageTopics: boolean
}

export interface RoomDTO {
  id: string
  slug: string | null
  kind: 'channel' | 'group' | 'dm'
  title: string
  description: string | null
  avatarUrl?: string | null
  visibility?: 'public' | 'private'
  inviteCode?: string | null
  announcementsOnly?: boolean
  isSgtGated: boolean
  isSeeded: boolean
  createdBy: string | null
  pinnedMessageId: string | null
  createdAt: string
  canEdit?: boolean
  myRole?: string | null
  myPermissions?: MemberPermissionsDTO | null
  isMember?: boolean
  memberCount?: number
  isJoined?: boolean
  lastMessageBody?: string | null
  lastMessageAt?: string | null
  lastMessageKind?: string | null
  peerWallet?: string | null
  peerLastSeenAt?: string | null
}

export interface RoomTopicDTO {
  id: string
  roomId: string
  title: string
  color: string
  createdBy: string | null
  createdAt: string
}

export interface RoomMemberDTO {
  walletAddress: string
  skrDomain: string | null
  displayName: string | null
  avatarUrl: string | null
  hasSgt: boolean
  role: 'owner' | 'mod' | 'member' | string
  permissions: MemberPermissionsDTO
  mutedUntil: string | null
  isBanned: boolean
  joinedAt: string
}

export interface PollOptionStatDTO {
  index: number
  text: string
  votes: number
  percentage: number
}

export interface PollStateDTO {
  id: string
  roomId: string
  messageId: string | null
  creatorWallet: string
  question: string
  kind: 'poll' | 'quiz'
  options: PollOptionStatDTO[]
  totalVotes: number
  myVoteIndex: number | null
  isAnonymous: boolean
  correctOptionIndex: number | null
  explanation: string | null
  closesAt: string | null
  createdAt: string
}

export interface SharedItemsResponse {
  media: Array<{ messageId: string; url: string; caption: string; createdAt: string }>
  files?: Array<{
    messageId: string
    kind: 'voice' | 'file'
    storagePath: string
    fileName: string
    mimeType: string
    sizeBytes: number
    durationMs: number | null
    signedUrl: string | null
    createdAt: string
  }>
  links: Array<{ messageId: string; url: string; body: string; createdAt: string }>
  cards: Array<{
    messageId: string
    kind: 'token_card' | 'alpha_call'
    symbol: string
    name: string
    assetType: string
    id: string
    priceUsd: number | null
    imageUrl: string | null
    createdAt: string
  }>
}

export interface PublicIdentityResponse {
  walletAddress: string
  skrDomain: string | null
  hasSgt: boolean
  displayName: string | null
  bio: string | null
  avatarUrl: string | null
  lastSeenAt: string | null
  callsCount: number
  avgRoiPct: number | null
  sharedRoomsCount: number
  alphaCalls: Array<{
    id: string
    roomId: string
    symbol: string
    direction: 'bullish' | 'bearish' | 'watch'
    thesis: string
    entryPriceUsd: number
    currentPriceUsd: number
    currentRoiPct: number
    assetType: 'solana_token' | 'rwa' | 'coin'
    tokenAddress: string | null
    coingeckoId: string | null
    createdAt: string
  }>
}

export interface AlphaCallDTO {
  id: string
  messageId: string
  roomId: string
  callerWallet: string
  assetType: 'solana_token' | 'rwa' | 'coin'
  tokenAddress: string | null
  poolAddress: string | null
  coingeckoId: string | null
  symbol: string
  imageUrl?: string | null
  direction: 'bullish' | 'bearish' | 'watch'
  thesis: string
  entryPriceUsd: number
  entryLiquidityUsd: number | null
  entryGtScore: number | null
  currentPriceUsd: number
  currentRoiPct: number
  lpWarning: boolean
  signedPayload: string
  signatureBase58: string
  memoTxSignature: string | null
  cluster: string
  createdAt: string
  priceUpdatedAt: string | null
}

export interface TipMetadataDTO {
  senderWallet: string
  recipientWallet: string
  recipientLabel: string
  amountLamports: string
  amountSol: number
  txSignature: string
  confirmedOnChain: boolean
  cluster: string
  note: string | null
}

export interface WalletSummaryResponse {
  walletAddress: string
  network: 'solana'
  filteredTotalUsd: number
  excludedHoldingsCount: number
  filterNote: string
  holdings: Array<{
    address: string
    name: string
    symbol: string
    imageUrl?: string | null
    tokenType: string
    balance: number
    priceUsd: number | null
    valueUsd: number | null
    liquidityUsd: number | null
    change24hPct: number | null
  }>
  pnl: {
    realizedPnlUsd: number | null
    unrealizedPnlUsd: number | null
    tradedTokensCount: number
    topTrades: Array<{
      address: string
      symbol: string
      name: string
      realizedPnlUsd: number | null
      unrealizedPnlUsd: number | null
      buyCount: number
      sellCount: number
    }>
    disclaimer: string
  }
  updatedAt: string
  attribution: AttributionDTO
}

export interface ForwardedFromDTO {
  roomId: string
  roomName: string
  senderLabel: string
  originalMessageId: string
}

export interface BotCommandSpecDTO {
  command: string
  description: string
}

export interface InlineBotButtonDTO {
  label: string
  action: 'callback' | 'open_token' | 'open_url'
  data: string
}

export interface BotDTO {
  id: string
  handle: string
  displayName: string
  description: string | null
  avatarUrl: string | null
  ownerWallet: string | null
  hasWebhook: boolean
  webhookUrl: string | null
  commands: BotCommandSpecDTO[]
  isBuiltin: boolean
  createdAt: string
}

export interface AttachmentDTO {
  storagePath: string
  kind: 'voice' | 'file'
  mimeType: string
  sizeBytes: number
  fileName: string
  durationMs: number | null
  signedUrl?: string | null
}

export interface MediaUploadUrlResponse {
  storagePath: string
  signedUploadUrl: string
  token: string
  expiresIn: number
  sanitizedFileName: string
  mimeType: string
}

export interface MessageDTO {
  id: string
  roomId: string
  senderWallet: string | null
  senderSkrDomain: string | null
  senderHasSgt: boolean
  senderDisplayName: string | null
  botId?: string | null
  replyToId: string | null
  topicId?: string | null
  kind: 'text' | 'token_card' | 'alpha_call' | 'tip' | 'system' | 'poll' | 'bot' | 'voice' | 'file'
  body: string
  metadata: {
    tokenCard?: TokenCardSnapshot
    alphaCall?: AlphaCallDTO
    tip?: TipMetadataDTO
    poll?: PollStateDTO
    pollId?: string
    media?: { url: string; kind: 'image' }
    attachment?: AttachmentDTO
    bot?: { id: string; handle: string; displayName: string }
    buttons?: InlineBotButtonDTO[][]
    [key: string]: unknown
  }
  reactions: Record<string, string[]>
  isPinned: boolean
  editedAt?: string | null
  forwardedFrom?: ForwardedFromDTO | null
  scheduledFor?: string | null
  dispatchedAt?: string | null
  encryptionVersion: number | null
  createdAt: string
}

export interface ScheduledMessageDTO {
  id: string
  roomId: string
  body: string
  scheduledFor: string
  createdAt: string
}

export interface BlockedWalletItem {
  walletAddress: string
  blockedAt: string
}

export interface PriceAlertDTO {
  id: string
  walletAddress: string
  roomId: string | null
  assetType: 'solana_token' | 'rwa' | 'coin'
  tokenAddress: string | null
  poolAddress: string | null
  coingeckoId: string | null
  symbol: string
  condition: 'price_above' | 'price_below' | 'liquidity_drop_pct'
  thresholdValue: number
  baselineValue: number | null
  isActive: boolean
  triggeredAt: string | null
  createdAt: string
}

const API_TIMEOUT_MS = 18_000
const UPLOAD_TIMEOUT_MS = 45_000
const API_RETRY_BACKOFFS_MS = [350, 900] as const
const FRIENDLY_NETWORK_ERROR =
  'Connection interrupted — please check your internet and try again.'

const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504])

function isTransientTransportError(err: unknown): boolean {
  const msg = (err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '')).toLowerCase()
  return (
    msg.includes('sslhandshakeexception') ||
    msg.includes('javax.net') ||
    msg.includes('java.net') ||
    msg.includes('connection closed') ||
    msg.includes('connection reset') ||
    msg.includes('network request failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('fetch failed:') ||
    msg.includes('aborterror') ||
    msg.includes('aborted') ||
    msg.includes('canceled') ||
    msg.includes('cancelled') ||
    msg.includes('timed out') ||
    msg.includes('timeout') ||
    msg.includes('socket') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('okhttp')
  )
}

function isRawNativeTransportString(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('javax.net.') ||
    lower.includes('java.net.') ||
    lower.includes('java.io.') ||
    lower.includes('okhttp') ||
    lower.includes('sslhandshakeexception') ||
    lower.includes('certpathvalidatorexception') ||
    lower.includes('network request failed') ||
    lower.includes('fetch failed:') ||
    lower.includes('fetch request has been canceled') ||
    lower.includes('aborterror')
  )
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = API_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
    token?: string | null
    body?: Record<string, unknown>
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const requestInit: RequestInit = {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  }

  const totalAttempts = 1 + API_RETRY_BACKOFFS_MS.length
  let lastTransportError = false

  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    try {
      const res = await fetchWithTimeout(`${ENV.apiUrl}${path}`, requestInit)

      if (RETRYABLE_HTTP_STATUSES.has(res.status)) {
        lastTransportError = true
        if (attempt < API_RETRY_BACKOFFS_MS.length) {
          await sleep(API_RETRY_BACKOFFS_MS[attempt])
          continue
        }
        throw new Error(FRIENDLY_NETWORK_ERROR)
      }

      const json = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string }
      } & T

      if (!res.ok) {
        const rawMsg = json?.error?.message ?? `Request failed (${res.status})`
        throw new Error(isRawNativeTransportString(rawMsg) ? FRIENDLY_NETWORK_ERROR : rawMsg)
      }

      return json as T
    } catch (err) {
      if (isTransientTransportError(err)) {
        lastTransportError = true
        if (attempt < API_RETRY_BACKOFFS_MS.length) {
          await sleep(API_RETRY_BACKOFFS_MS[attempt])
          continue
        }
        throw new Error(FRIENDLY_NETWORK_ERROR)
      }
      if (err instanceof Error && isRawNativeTransportString(err.message)) {
        throw new Error(FRIENDLY_NETWORK_ERROR)
      }
      throw err
    }
  }

  throw new Error(lastTransportError ? FRIENDLY_NETWORK_ERROR : 'Request failed.')
}

export function fetchSkrSnapshot(): Promise<SkrSnapshot> {
  return apiFetch<SkrSnapshot>('/api/cg/skr')
}

export function fetchSolanaPulse(
  tab: 'trending' | 'new' | 'radar',
  page: number = 1,
): Promise<{
  tab: string
  page: number
  hasMore: boolean
  items: PulsePoolItem[]
  updatedAt: string
  attribution: AttributionDTO
}> {
  return apiFetch(`/api/cg/solana/pulse?tab=${tab}&page=${page}`)
}

export function fetchRwaMarkets(
  page: number = 1,
): Promise<{
  page: number
  hasMore: boolean
  items: RwaMarketItem[]
  issuersCount: number
  updatedAt: string
  attribution: AttributionDTO
}> {
  return apiFetch(`/api/cg/rwa/markets?page=${page}`)
}

export function fetchSolanaTokenIntel(address: string): Promise<TokenIntelResponse> {
  return apiFetch(`/api/cg/solana/token/${encodeURIComponent(address)}`)
}

export function fetchSolanaTokenOhlcv(
  address: string,
  timeframe: 'day' | 'hour' | 'minute',
  aggregate: string,
  limit: number,
): Promise<TokenOhlcvResponse> {
  return apiFetch(
    `/api/cg/solana/token/${encodeURIComponent(address)}/ohlcv?timeframe=${timeframe}&aggregate=${encodeURIComponent(aggregate)}&limit=${limit}`,
  )
}

export function fetchRwaIntel(id: string): Promise<TokenIntelResponse> {
  return apiFetch(`/api/cg/rwa/${encodeURIComponent(id)}`)
}

export function fetchRwaMarketChart(
  id: string,
  days: '1' | '7' | '30' | '365',
): Promise<{
  id: string
  days: string
  closes: number[]
  attribution: AttributionDTO
}> {
  return apiFetch(`/api/cg/rwa/${encodeURIComponent(id)}/chart?days=${days}`)
}

export function fetchPoolLiquidityEvents(poolAddress: string): Promise<LiquidityEventsResponse> {
  return apiFetch(`/api/cg/solana/pool/${encodeURIComponent(poolAddress)}/liquidity-events`)
}

export function searchVyronaAssets(q: string): Promise<SearchAssetsResponse> {
  return apiFetch(`/api/cg/solana/search?q=${encodeURIComponent(q)}`)
}

export function fetchSolanaDiscover(params: SolanaDiscoverParams): Promise<SolanaDiscoverResponse> {
  const qs = new URLSearchParams()
  qs.set('mode', params.mode)
  if (params.dex && params.dex !== 'all') qs.set('dex', params.dex)
  if (params.minLiquidity && params.minLiquidity > 0) qs.set('minLiquidity', String(params.minLiquidity))
  if (params.minMarketCap && params.minMarketCap > 0) qs.set('minMarketCap', String(params.minMarketCap))
  if (params.minVolume && params.minVolume > 0) qs.set('minVolume', String(params.minVolume))
  if (params.sort) qs.set('sort', params.sort)
  if (params.goodGtScore) qs.set('goodGtScore', 'true')
  if (params.page && params.page > 1) qs.set('page', String(params.page))
  return apiFetch<SolanaDiscoverResponse>(`/api/cg/solana/discover?${qs.toString()}`)
}

export function searchUsers(
  token: string,
  q: string,
): Promise<{ users: SearchUserDTO[] }> {
  return apiFetch<{ users: SearchUserDTO[] }>(
    `/api/users/search?q=${encodeURIComponent(q.trim())}`,
    { token },
  )
}

export function requestSiwsNonce(): Promise<SiwsChallengeResponse> {
  return apiFetch<SiwsChallengeResponse>('/api/auth/siws/nonce', { method: 'POST' })
}

export function verifySiws(payload: {
  input: Record<string, unknown>
  output: {
    account: { address: string }
    signedMessage: number[]
    signature: number[]
  }
}): Promise<{ token: string; user: VyronaUser }> {
  return apiFetch<{ token: string; user: VyronaUser }>('/api/auth/siws/verify', {
    method: 'POST',
    body: payload,
  })
}

export function updateAccountProfile(
  token: string,
  payload: {
    displayName?: string | null
    bio?: string | null
    avatarUrl?: string | null
    pnlOptIn?: boolean
    readReceiptsEnabled?: boolean
    lastSeenEnabled?: boolean
    fcmToken?: string | null
  },
): Promise<{ user: VyronaUser }> {
  return apiFetch<{ user: VyronaUser }>('/api/account/profile', {
    method: 'PATCH',
    token,
    body: payload,
  })
}

export function sendAccountHeartbeat(token: string): Promise<{ ok: boolean; lastSeenAt: string }> {
  return apiFetch<{ ok: boolean; lastSeenAt: string }>('/api/account/heartbeat', {
    method: 'POST',
    token,
  })
}

export function deleteAccountData(token: string): Promise<{ deleted: boolean; walletAddress: string }> {
  return apiFetch<{ deleted: boolean; walletAddress: string }>('/api/account', {
    method: 'DELETE',
    token,
    body: { confirm: 'DELETE_MY_DATA' },
  })
}

export function fetchRooms(token?: string | null): Promise<{ rooms: RoomDTO[] }> {
  return apiFetch<{ rooms: RoomDTO[] }>('/api/rooms', { token })
}

export function createGroupRoom(
  token: string,
  payload: {
    kind?: 'channel' | 'group'
    title: string
    description?: string
    avatarUrl?: string | null
    isSgtGated?: boolean
    visibility?: 'public' | 'private'
    announcementsOnly?: boolean
  },
): Promise<{ room: RoomDTO }> {
  return apiFetch<{ room: RoomDTO }>('/api/rooms', {
    method: 'POST',
    token,
    body: payload,
  })
}

export function updateRoomSettings(
  token: string,
  roomId: string,
  payload: {
    title?: string
    description?: string | null
    avatarUrl?: string | null
    visibility?: 'public' | 'private'
    announcementsOnly?: boolean
  },
): Promise<{ room: RoomDTO }> {
  return apiFetch<{ room: RoomDTO }>(`/api/rooms/${encodeURIComponent(roomId)}`, {
    method: 'PATCH',
    token,
    body: payload,
  })
}

export function discoverPublicRooms(params: {
  q?: string
  kind?: 'all' | 'channel' | 'group'
  token?: string | null
}): Promise<{ rooms: RoomDTO[] }> {
  const qs = new URLSearchParams()
  if (params.q?.trim()) qs.set('q', params.q.trim())
  if (params.kind && params.kind !== 'all') qs.set('kind', params.kind)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<{ rooms: RoomDTO[] }>(`/api/rooms/discover${suffix}`, { token: params.token })
}

export function joinRoomByInviteCode(
  token: string,
  inviteCode: string,
): Promise<{ joined: boolean; room: RoomDTO }> {
  return apiFetch(`/api/rooms/join/${encodeURIComponent(inviteCode.trim())}`, {
    method: 'POST',
    token,
  })
}

export function joinPublicRoom(
  token: string,
  roomId: string,
): Promise<{ joined: boolean; room: RoomDTO }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/join`, {
    method: 'POST',
    token,
  })
}

export function rotateRoomInviteCode(
  token: string,
  roomId: string,
): Promise<{ roomId: string; inviteCode: string }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/invite/rotate`, {
    method: 'POST',
    token,
  })
}

export function fetchRoomMembers(
  roomId: string,
  token?: string | null,
): Promise<{ members: RoomMemberDTO[] }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/members`, { token })
}

export function moderateRoomMember(
  token: string,
  roomId: string,
  targetWallet: string,
  payload: {
    role?: 'mod' | 'member'
    permissions?: Partial<MemberPermissionsDTO>
    muteMinutes?: number | null
    remove?: boolean
    isBanned?: boolean
  },
): Promise<{ updated?: boolean; removed?: boolean; targetWallet: string }> {
  return apiFetch(
    `/api/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(targetWallet)}`,
    {
      method: 'PATCH',
      token,
      body: payload,
    },
  )
}

export function fetchRoomTopics(
  roomId: string,
  token?: string | null,
): Promise<{ topics: RoomTopicDTO[] }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/topics`, { token })
}

export function createRoomTopic(
  token: string,
  roomId: string,
  payload: { title: string; color?: string },
): Promise<{ topic: RoomTopicDTO }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/topics`, {
    method: 'POST',
    token,
    body: payload,
  })
}

export function deleteRoomTopic(
  token: string,
  roomId: string,
  topicId: string,
): Promise<{ deleted: boolean; topicId: string }> {
  return apiFetch(
    `/api/rooms/${encodeURIComponent(roomId)}/topics/${encodeURIComponent(topicId)}`,
    {
      method: 'DELETE',
      token,
    },
  )
}

export function createRoomPoll(
  token: string,
  roomId: string,
  payload: {
    question: string
    kind: 'poll' | 'quiz'
    options: string[]
    correctOptionIndex?: number | null
    explanation?: string | null
    isAnonymous?: boolean
    topicId?: string | null
  },
): Promise<{ poll: PollStateDTO; message: MessageDTO }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/polls`, {
    method: 'POST',
    token,
    body: payload,
  })
}

export function voteOnPoll(
  token: string,
  pollId: string,
  optionIndex: number,
): Promise<{ poll: PollStateDTO }> {
  return apiFetch(`/api/polls/${encodeURIComponent(pollId)}/vote`, {
    method: 'POST',
    token,
    body: { optionIndex },
  })
}

export function fetchRoomSharedItems(
  roomId: string,
  token?: string | null,
): Promise<SharedItemsResponse> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/shared`, { token })
}

export function fetchUserIdentity(
  walletAddress: string,
  token?: string | null,
): Promise<PublicIdentityResponse> {
  return apiFetch(`/api/identity/${encodeURIComponent(walletAddress)}`, { token })
}

export function openDmRoom(token: string, peerWallet: string): Promise<{ room: RoomDTO }> {
  return apiFetch<{ room: RoomDTO }>('/api/rooms/dm', {
    method: 'POST',
    token,
    body: { peerWallet },
  })
}

export function fetchRoomMessages(
  roomId: string,
  token?: string | null,
  q?: string | null,
  topicId?: string | null,
): Promise<{
  room: RoomDTO
  messages: MessageDTO[]
  topics?: RoomTopicDTO[]
  bots?: BotDTO[]
  peerLastReadAt?: string | null
  readBy?: Array<{ walletAddress: string; lastReadAt: string }>
  peerLastSeenAt?: string | null
}> {
  const params = new URLSearchParams()
  if (q?.trim()) params.set('q', q.trim())
  if (topicId?.trim()) params.set('topicId', topicId.trim())
  const qs = params.toString() ? `?${params.toString()}` : ''
  return apiFetch(`/api/rooms/${roomId}/messages${qs}`, {
    token,
  })
}

export function requestMediaUploadUrl(
  token: string,
  payload: {
    roomId: string
    kind: 'voice' | 'file'
    mimeType: string
    sizeBytes: number
    fileName?: string
    durationMs?: number | null
  },
): Promise<MediaUploadUrlResponse> {
  return apiFetch<MediaUploadUrlResponse>('/api/media/upload-url', {
    method: 'POST',
    token,
    body: payload,
  })
}

function putBinaryViaXhr(
  url: string,
  bytes: Blob | ArrayBuffer,
  mimeType: string,
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url, true)
    xhr.timeout = timeoutMs
    xhr.setRequestHeader('content-type', mimeType)
    xhr.setRequestHeader('cache-control', 'max-age=3600')
    xhr.setRequestHeader('x-upsert', 'false')

    xhr.onload = () => {
      resolve({
        status: xhr.status,
        text: typeof xhr.responseText === 'string' ? xhr.responseText : '',
      })
    }
    xhr.onerror = () => {
      reject(new Error('Network request failed'))
    }
    xhr.ontimeout = () => {
      reject(new Error('Upload timed out'))
    }
    xhr.onabort = () => {
      reject(new Error('Upload canceled'))
    }
    xhr.send(bytes as unknown as Document | XMLHttpRequestBodyInit | null)
  })
}

export async function uploadBytesToSignedUrl(
  signedUploadUrl: string,
  bytes: Blob | ArrayBuffer,
  mimeType: string,
): Promise<void> {
  const totalAttempts = 1 + API_RETRY_BACKOFFS_MS.length
  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    try {
      const res = await putBinaryViaXhr(signedUploadUrl, bytes, mimeType, UPLOAD_TIMEOUT_MS)
      if (RETRYABLE_HTTP_STATUSES.has(res.status) && attempt < API_RETRY_BACKOFFS_MS.length) {
        await sleep(API_RETRY_BACKOFFS_MS[attempt])
        continue
      }
      if (res.status < 200 || res.status >= 300) {
        const errText = res.text.trim()
        throw new Error(
          errText && !isRawNativeTransportString(errText)
            ? errText
            : `Upload failed (HTTP ${res.status})`,
        )
      }
      return
    } catch (err) {
      if (isTransientTransportError(err)) {
        if (attempt < API_RETRY_BACKOFFS_MS.length) {
          await sleep(API_RETRY_BACKOFFS_MS[attempt])
          continue
        }
        throw new Error(FRIENDLY_NETWORK_ERROR)
      }
      if (err instanceof Error && isRawNativeTransportString(err.message)) {
        throw new Error(FRIENDLY_NETWORK_ERROR)
      }
      throw err
    }
  }
}

export function sendRoomMessage(
  token: string,
  roomId: string,
  payload: {
    body: string
    replyToId?: string | null
    topicId?: string | null
    mediaUrl?: string | null
    attachment?: {
      storagePath: string
      kind: 'voice' | 'file'
      mimeType: string
      sizeBytes: number
      fileName?: string
      durationMs?: number | null
    } | null
    tokenCardRef?: { assetType: 'solana_token' | 'rwa'; id: string } | null
    scheduledFor?: string | null
  },
): Promise<{ message: MessageDTO; scheduled?: boolean }> {
  return apiFetch<{ message: MessageDTO; scheduled?: boolean }>(`/api/rooms/${roomId}/messages`, {
    method: 'POST',
    token,
    body: payload,
  })
}

export function editRoomMessage(
  token: string,
  roomId: string,
  messageId: string,
  body: string,
): Promise<{ message: { id: string; roomId: string; body: string; editedAt: string } }> {
  return apiFetch(`/api/rooms/${roomId}/messages/${messageId}`, {
    method: 'PATCH',
    token,
    body: { body },
  })
}

export function deleteRoomMessage(
  token: string,
  roomId: string,
  messageId: string,
): Promise<{ deleted: boolean; roomId: string; messageId: string }> {
  return apiFetch(`/api/rooms/${roomId}/messages/${messageId}`, {
    method: 'DELETE',
    token,
  })
}

export function forwardRoomMessage(
  token: string,
  roomId: string,
  messageId: string,
  targetRoomId: string,
): Promise<{ message: MessageDTO }> {
  return apiFetch(`/api/rooms/${roomId}/messages/${messageId}/forward`, {
    method: 'POST',
    token,
    body: { targetRoomId },
  })
}

export function fetchScheduledMessages(
  token: string,
  roomId: string,
): Promise<{ scheduled: ScheduledMessageDTO[] }> {
  return apiFetch(`/api/rooms/${roomId}/scheduled`, { token })
}

export function cancelScheduledMessage(
  token: string,
  roomId: string,
  messageId: string,
): Promise<{ cancelled: boolean; messageId: string }> {
  return apiFetch(`/api/rooms/${roomId}/scheduled/${messageId}`, {
    method: 'DELETE',
    token,
  })
}

export function markRoomRead(
  token: string,
  roomId: string,
): Promise<{ recorded: boolean; lastReadAt?: string }> {
  return apiFetch(`/api/rooms/${roomId}/read`, {
    method: 'POST',
    token,
  })
}

export function toggleMessageReaction(
  token: string,
  roomId: string,
  messageId: string,
  emoji: string,
): Promise<{ messageId: string; reactions: Record<string, string[]> }> {
  return apiFetch<{ messageId: string; reactions: Record<string, string[]> }>(
    `/api/rooms/${roomId}/messages/${messageId}/reactions`,
    {
      method: 'POST',
      token,
      body: { emoji },
    },
  )
}

export function pinRoomMessage(
  token: string,
  roomId: string,
  messageId: string,
  pinned: boolean,
): Promise<{ roomId: string; pinnedMessageId: string | null }> {
  return apiFetch<{ roomId: string; pinnedMessageId: string | null }>(
    `/api/rooms/${roomId}/messages/${messageId}/pin`,
    {
      method: 'POST',
      token,
      body: { pinned },
    },
  )
}

export function fetchBlockedWallets(token: string): Promise<{ blockedWallets: BlockedWalletItem[] }> {
  return apiFetch<{ blockedWallets: BlockedWalletItem[] }>('/api/moderation/blocks', { token })
}

export function reportContent(
  token: string,
  payload: { targetWallet?: string; targetMessageId?: string; reason: string },
): Promise<{ reported: boolean; id: string }> {
  return apiFetch<{ reported: boolean; id: string }>('/api/moderation/report', {
    method: 'POST',
    token,
    body: payload,
  })
}

export function blockUserWallet(
  token: string,
  targetWallet: string,
): Promise<{ blocked: boolean; targetWallet: string }> {
  return apiFetch<{ blocked: boolean; targetWallet: string }>('/api/moderation/block', {
    method: 'POST',
    token,
    body: { targetWallet },
  })
}

export function unblockUserWallet(
  token: string,
  targetWallet: string,
): Promise<{ blocked: boolean; targetWallet: string }> {
  return apiFetch<{ blocked: boolean; targetWallet: string }>(
    `/api/moderation/block/${encodeURIComponent(targetWallet)}`,
    {
      method: 'DELETE',
      token,
    },
  )
}

export function createSignedAlphaCall(
  token: string,
  payload: {
    roomId: string
    assetType: 'solana_token' | 'rwa'
    tokenAddress?: string
    coingeckoId?: string
    direction: 'bullish' | 'bearish' | 'watch'
    thesis: string
    signedPayload: string
    signatureBase58: string
    memoTxSignature?: string
  },
): Promise<{ alphaCall: AlphaCallDTO; message: MessageDTO }> {
  return apiFetch<{ alphaCall: AlphaCallDTO; message: MessageDTO }>('/api/alpha-calls', {
    method: 'POST',
    token,
    body: payload,
  })
}

export function fetchAlphaCalls(params: {
  roomId?: string
  callerWallet?: string
  limit?: number
}): Promise<{ calls: AlphaCallDTO[] }> {
  const qs = new URLSearchParams()
  if (params.roomId) qs.set('roomId', params.roomId)
  if (params.callerWallet) qs.set('callerWallet', params.callerWallet)
  if (params.limit) qs.set('limit', String(params.limit))
  return apiFetch<{ calls: AlphaCallDTO[] }>(`/api/alpha-calls?${qs.toString()}`)
}

export function confirmDevnetTip(
  token: string,
  payload: {
    roomId: string
    recipientWallet: string
    amountLamports: string
    txSignature: string
    note?: string
  },
): Promise<{ verified: boolean; txSignature: string; message: MessageDTO }> {
  return apiFetch<{ verified: boolean; txSignature: string; message: MessageDTO }>(
    '/api/tips/confirm',
    {
      method: 'POST',
      token,
      body: payload,
    },
  )
}

export function fetchWalletSummary(
  token: string,
  walletAddress: string,
): Promise<WalletSummaryResponse> {
  return apiFetch<WalletSummaryResponse>(
    `/api/cg/wallet/${encodeURIComponent(walletAddress)}/summary`,
    { token },
  )
}

export function fetchAlerts(token: string): Promise<{ alerts: PriceAlertDTO[] }> {
  return apiFetch<{ alerts: PriceAlertDTO[] }>('/api/alerts', { token })
}

export function createPriceAlert(
  token: string,
  payload: {
    roomId?: string
    assetType: 'solana_token' | 'rwa'
    tokenAddress?: string
    poolAddress?: string
    coingeckoId?: string
    symbol: string
    condition: 'price_above' | 'price_below' | 'liquidity_drop_pct'
    thresholdValue: number
    baselineValue?: number
  },
): Promise<{ alert: PriceAlertDTO }> {
  return apiFetch<{ alert: PriceAlertDTO }>('/api/alerts', {
    method: 'POST',
    token,
    body: payload,
  })
}

export function deletePriceAlert(
  token: string,
  alertId: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(`/api/alerts/${encodeURIComponent(alertId)}`, {
    method: 'DELETE',
    token,
  })
}

export function fetchSolanaTokenLogos(
  addresses: string[],
): Promise<{ logos: Record<string, string | null> }> {
  const qs = encodeURIComponent(addresses.join(','))
  return apiFetch<{ logos: Record<string, string | null> }>(`/api/cg/solana/tokens/meta?addresses=${qs}`)
}

export function fetchBots(token?: string | null): Promise<{ bots: BotDTO[]; migrated?: boolean }> {
  return apiFetch('/api/bots', { token })
}

export function createDeveloperBot(
  token: string,
  payload: {
    handle: string
    displayName: string
    description?: string
    webhookUrl?: string | null
    commands?: BotCommandSpecDTO[]
  },
): Promise<{ bot: BotDTO; botToken: string; webhookSecret: string }> {
  return apiFetch('/api/bots', {
    method: 'POST',
    token,
    body: payload,
  })
}

export function updateDeveloperBot(
  token: string,
  botId: string,
  payload: {
    displayName?: string
    description?: string | null
    webhookUrl?: string | null
    commands?: BotCommandSpecDTO[]
    rotateToken?: boolean
  },
): Promise<{ bot: BotDTO; botToken?: string }> {
  return apiFetch(`/api/bots/${encodeURIComponent(botId)}`, {
    method: 'PATCH',
    token,
    body: payload,
  })
}

export function deleteDeveloperBot(
  token: string,
  botId: string,
): Promise<{ deleted: boolean; botId: string }> {
  return apiFetch(`/api/bots/${encodeURIComponent(botId)}`, {
    method: 'DELETE',
    token,
  })
}

export function fetchRoomBots(
  roomId: string,
  token?: string | null,
): Promise<{ bots: BotDTO[] }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/bots`, { token })
}

export function installBotInRoom(
  token: string,
  roomId: string,
  botId: string,
): Promise<{ installed: boolean; roomId: string; botId: string }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/bots/${encodeURIComponent(botId)}`, {
    method: 'POST',
    token,
  })
}

export function removeBotFromRoom(
  token: string,
  roomId: string,
  botId: string,
): Promise<{ removed: boolean; roomId: string; botId: string }> {
  return apiFetch(`/api/rooms/${encodeURIComponent(roomId)}/bots/${encodeURIComponent(botId)}`, {
    method: 'DELETE',
    token,
  })
}

export function invokeBotCallback(
  token: string,
  payload: {
    roomId: string
    messageId: string
    botId: string
    callbackData: string
  },
): Promise<{ ok: boolean; refreshed?: boolean; executed?: string; webhookDelivered?: boolean }> {
  return apiFetch('/api/bots/callback', {
    method: 'POST',
    token,
    body: payload,
  })
}
