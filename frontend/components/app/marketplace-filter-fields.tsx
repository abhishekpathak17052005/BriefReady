import type { FreelancerProviderType, FreelancerSort } from '@/lib/clarification-api'

export type MarketplaceFilters = {
  providerType: FreelancerProviderType | ''
  minimumRating: string
  sortBy: FreelancerSort
}

export const defaultMarketplaceFilters: MarketplaceFilters = {
  providerType: '',
  minimumRating: '',
  sortBy: 'name',
}

export function marketplaceDirectoryOptions(filters: MarketplaceFilters) {
  return {
    provider_type: filters.providerType || undefined,
    min_rating: filters.minimumRating ? Number(filters.minimumRating) : undefined,
    sort_by: filters.sortBy,
  }
}

export function MarketplaceFilterFields({ filters, onChange }: {
  filters: MarketplaceFilters
  onChange: (changes: Partial<MarketplaceFilters>) => void
}) {
  const selectClass = 'mt-1.5 h-10 w-full min-w-0 rounded-lg border bg-white/75 px-3 text-sm font-normal text-foreground'
  return (
    <>
      <label className="min-w-0 text-xs font-semibold text-foreground">
        Provider type
        <select className={selectClass} value={filters.providerType} onChange={(event) => onChange({ providerType: event.target.value as MarketplaceFilters['providerType'] })}>
          <option value="">Freelancers and teams</option>
          <option value="individual">Individual freelancers</option>
          <option value="team">Development teams</option>
        </select>
      </label>
      <label className="min-w-0 text-xs font-semibold text-foreground">
        Minimum project rating
        <select className={selectClass} value={filters.minimumRating} onChange={(event) => onChange({ minimumRating: event.target.value })}>
          <option value="">Any rating</option>
          <option value="3">3 or higher</option>
          <option value="4">4 or higher</option>
          <option value="4.5">4.5 or higher</option>
          <option value="5">5 only</option>
        </select>
      </label>
      <label className="min-w-0 text-xs font-semibold text-foreground">
        Sort by
        <select className={selectClass} value={filters.sortBy} onChange={(event) => onChange({ sortBy: event.target.value as FreelancerSort })}>
          <option value="name">Name</option>
          <option value="rating">Highest rated</option>
          <option value="experience">Most experienced</option>
        </select>
      </label>
    </>
  )
}
