export function filterDashboardRecentWos(recentWos, now, DateConstructor) {
  if (!Array.isArray(recentWos)) return [];
  return recentWos.filter((wo) => {
    if (!wo || !wo.created_at) return false;
    const date = new DateConstructor(wo.created_at);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  });
}

export function wrapSumDashboardTemplate(template) {
  if (typeof template !== 'function') throw new TypeError('SUM dashboard template is unavailable');
  return (context, cariGlobal, pencetak) => {
    const originalData = context.dashboardData;
    if (!originalData || !Array.isArray(originalData.recentWOs)) {
      return template(context, cariGlobal, pencetak);
    }

    const DateConstructor = cariGlobal('Date') || Date;
    context.dashboardData = {
      ...originalData,
      recentWOs: filterDashboardRecentWos(
        originalData.recentWOs,
        new DateConstructor(),
        DateConstructor,
      ),
    };
    try {
      return template(context, cariGlobal, pencetak);
    } finally {
      context.dashboardData = originalData;
    }
  };
}
