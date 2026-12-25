// The buttons that can stand on the first page. Their names are needed there and where they are chosen.
import { Download, FileText, Globe, LayoutTemplate, Search, Sparkles, Table2 } from 'lucide-react'

export const QUICKS: Record<string, [any, string, string]> = { page: [FileText, 'صفحة فاضية', 'Blank page'], db: [Table2, 'جدول', 'Database'], tpl: [LayoutTemplate, 'من قالب', 'From a template'], import: [Download, 'استيراد من Notion', 'Import from Notion'], ask: [Sparkles, 'اسأل المساعد', 'Ask the assistant'], web: [Globe, 'احفظ من الويب', 'Save from the web'], find: [Search, 'ابحث', 'Search'] }
