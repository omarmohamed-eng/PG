// Words that both the app and the files it makes need, as [Arabic, English].
export const AGG_NAMES: Record<string, [string, string]> = {
  none: ['من غير', 'None'], count_all: ['عدد الصفوف', 'Count all'], count_values: ['عدد القيم', 'Count values'], count_unique: ['قيم مختلفة', 'Count unique values'], count_empty: ['عدد الفاضي', 'Count empty'], count_not_empty: ['عدد المليان', 'Count not empty'], percent_empty: ['نسبة الفاضي', 'Percent empty'], percent_not_empty: ['نسبة المليان', 'Percent not empty'],
  sum: ['المجموع', 'Sum'], average: ['المتوسط', 'Average'], median: ['الوسيط', 'Median'], min: ['الأقل', 'Min'], max: ['الأكبر', 'Max'], range: ['الفرق', 'Range'], earliest: ['أقرب تاريخ', 'Earliest date'], latest: ['أبعد تاريخ', 'Latest date'], date_range: ['المدة', 'Date range'],
  checked: ['المتعلّم عليه', 'Checked'], unchecked: ['غير المتعلّم', 'Unchecked'], percent_checked: ['نسبة المتعلّم', 'Percent checked'], percent_unchecked: ['نسبة غير المتعلّم', 'Percent unchecked'], show_original: ['اعرض القيم', 'Show original'], show_unique: ['اعرض من غير تكرار', 'Show unique values'],
}
/** Shorter names for the row of totals. */
export const AGG_SHORT: Record<string, [string, string]> = { count_all: ['العدد', 'Count'], count_values: ['القيم', 'Values'], count_unique: ['مختلف', 'Unique'], count_empty: ['فاضي', 'Empty'], count_not_empty: ['مليان', 'Filled'], percent_empty: ['فاضي', 'Empty'], percent_not_empty: ['مليان', 'Filled'], percent_checked: ['خلص', 'Checked'], percent_unchecked: ['باقي', 'Unchecked'] }
