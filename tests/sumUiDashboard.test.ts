import { describe, expect, it } from 'vitest';
import {
  filterDashboardRecentWos,
  wrapSumDashboardTemplate,
} from '../workers/sum/src/ui-dashboard-transform.js';

class TanggalTetap extends Date {
  constructor(value?: string | number | Date) {
    super(value === undefined ? '2026-12-04T12:00:00Z' : value);
  }

  getFullYear() {
    return this.getUTCFullYear();
  }

  getMonth() {
    return this.getUTCMonth();
  }
}

describe('SUM dashboard period scope', () => {
  it('keeps only recent work orders created in the current month', () => {
    const now = new TanggalTetap();
    const recentWos = [
      { id: 'current', created_at: '2026-12-02T03:00:00Z' },
      { id: 'previous', created_at: '2026-11-30T03:00:00Z' },
      { id: 'missing-date' },
    ];

    expect(filterDashboardRecentWos(recentWos, now, TanggalTetap).map((wo) => wo.id)).toEqual(['current']);
  });

  it('filters only the recent-WO list and restores the original template context', () => {
    const originalData = {
      recentWOs: [
        { id: 'current', created_at: '2026-12-02T03:00:00Z' },
        { id: 'previous', created_at: '2026-11-30T03:00:00Z' },
      ],
      pendingItems: [{ id: 'old-pending' }],
    };
    const context = { dashboardData: originalData };
    const template = wrapSumDashboardTemplate((scope) => {
      expect(scope.dashboardData.pendingItems).toBe(originalData.pendingItems);
      return scope.dashboardData.recentWOs.map((wo) => wo.id).join(',');
    });

    const result = template(context, (name) => name === 'Date' ? TanggalTetap : undefined, {});

    expect(result).toBe('current');
    expect(context.dashboardData).toBe(originalData);
  });
});
