// Icons people can give to pages. Each is drawn from the lucide set.
import type { LucideIcon } from 'lucide-react'
import {
  House, FileText, Files, Folder, FolderOpen, Book, BookOpen, Bookmark, Notebook, NotebookPen, Clipboard, ClipboardList, ClipboardCheck, ListChecks, ListTodo, CheckCheck, CircleCheck, Calendar,
  CalendarDays, Clock, AlarmClock, Timer, Hourglass, Target, Flag, Trophy, Award, Medal, Star, Heart, ThumbsUp, Smile, User, Users, UserRound, UsersRound, Contact, IdCard, Briefcase, Building,
  Building2, Store, ShoppingCart, ShoppingBag, Package, Truck, Plane, Car, Bike, Map as IMap, MapPin, Globe, Compass, Navigation, Mail, Inbox, Send, MessageSquare, MessageCircle, Phone, Video, Mic,
  Camera, Image as IImage, Images, Film, Music, Headphones, Palette, Brush, Pen, Pencil, PenTool, Ruler, Scissors, Lightbulb, Sparkles, Zap, Flame, Rocket, Megaphone, Bell, Volume2, Radio, Tv,
  Monitor, Laptop, Smartphone, Tablet, Server, Database, HardDrive, Cloud, Wifi, Code, Terminal, GitBranch, GitMerge, Bug, Wrench, Hammer, Settings, SlidersHorizontal, Shield, ShieldCheck, Lock, Key,
  Fingerprint, Eye, Search, Filter, ChartColumn, ChartLine, ChartPie, TrendingUp, TrendingDown, Activity, Gauge, Percent, Calculator, Wallet, CreditCard, Banknote, Coins, PiggyBank, Receipt, Landmark,
  Scale, Gavel, GraduationCap, School, Library, Microscope, FlaskConical, Atom, Dna, Stethoscope, Pill, Hospital, HeartPulse, Dumbbell, Apple, Coffee, Utensils, ChefHat, Pizza, Cake, Wine, Leaf,
  TreePine, Flower, Sprout, Sun, Moon, CloudRain, Snowflake, Umbrella, Droplet, Mountain, Waves, Tent, Anchor, Ship, Train, Bus, Fuel, PawPrint, Cat, Dog, Bird, Fish, Baby, Gift, PartyPopper,
  Gamepad2, Puzzle, Dices, Crown, Gem, Diamond, Layers, LayoutDashboard, LayoutGrid, Kanban, Table, Columns3, PanelsTopLeft, Component, Box, Boxes, Archive, Tag, Tags, Hash, AtSign, Link, Paperclip,
  Download, Upload, Share2, RefreshCw, Recycle, Power, Plug, BatteryFull, Bot, Brain, Cpu, QrCode, ScanLine, Printer, Newspaper, ScrollText, Handshake, Hand, HandHeart, LifeBuoy, CircleHelp, Info,
  TriangleAlert, Circle, Square, Triangle, Hexagon, Plus, Check, Play, ArrowRight, ExternalLink,
} from 'lucide-react'

export const PICONS: Record<string, LucideIcon> = {
  'house': House, 'file-text': FileText, 'files': Files, 'folder': Folder, 'folder-open': FolderOpen, 'book': Book, 'book-open': BookOpen, 'bookmark': Bookmark, 'notebook': Notebook, 'notebook-pen':
  NotebookPen, 'clipboard': Clipboard, 'clipboard-list': ClipboardList, 'clipboard-check': ClipboardCheck, 'list-checks': ListChecks, 'list-todo': ListTodo, 'check-check': CheckCheck, 'circle-check':
  CircleCheck, 'calendar': Calendar, 'calendar-days': CalendarDays, 'clock': Clock, 'alarm-clock': AlarmClock, 'timer': Timer, 'hourglass': Hourglass, 'target': Target, 'flag': Flag, 'trophy': Trophy,
  'award': Award, 'medal': Medal, 'star': Star, 'heart': Heart, 'thumbs-up': ThumbsUp, 'smile': Smile, 'user': User, 'users': Users, 'user-round': UserRound, 'users-round': UsersRound, 'contact':
  Contact, 'id-card': IdCard, 'briefcase': Briefcase, 'building': Building, 'building-2': Building2, 'store': Store, 'shopping-cart': ShoppingCart, 'shopping-bag': ShoppingBag, 'package': Package,
  'truck': Truck, 'plane': Plane, 'car': Car, 'bike': Bike, 'map': IMap, 'map-pin': MapPin, 'globe': Globe, 'compass': Compass, 'navigation': Navigation, 'mail': Mail, 'inbox': Inbox, 'send': Send,
  'message-square': MessageSquare, 'message-circle': MessageCircle, 'phone': Phone, 'video': Video, 'mic': Mic, 'camera': Camera, 'image': IImage, 'images': Images, 'film': Film, 'music': Music,
  'headphones': Headphones, 'palette': Palette, 'brush': Brush, 'pen': Pen, 'pencil': Pencil, 'pen-tool': PenTool, 'ruler': Ruler, 'scissors': Scissors, 'lightbulb': Lightbulb, 'sparkles': Sparkles,
  'zap': Zap, 'flame': Flame, 'rocket': Rocket, 'megaphone': Megaphone, 'bell': Bell, 'volume-2': Volume2, 'radio': Radio, 'tv': Tv, 'monitor': Monitor, 'laptop': Laptop, 'smartphone': Smartphone,
  'tablet': Tablet, 'server': Server, 'database': Database, 'hard-drive': HardDrive, 'cloud': Cloud, 'wifi': Wifi, 'code': Code, 'terminal': Terminal, 'git-branch': GitBranch, 'git-merge': GitMerge,
  'bug': Bug, 'wrench': Wrench, 'hammer': Hammer, 'settings': Settings, 'sliders-horizontal': SlidersHorizontal, 'shield': Shield, 'shield-check': ShieldCheck, 'lock': Lock, 'key': Key, 'fingerprint':
  Fingerprint, 'eye': Eye, 'search': Search, 'filter': Filter, 'chart-column': ChartColumn, 'chart-line': ChartLine, 'chart-pie': ChartPie, 'trending-up': TrendingUp, 'trending-down': TrendingDown,
  'activity': Activity, 'gauge': Gauge, 'percent': Percent, 'calculator': Calculator, 'wallet': Wallet, 'credit-card': CreditCard, 'banknote': Banknote, 'coins': Coins, 'piggy-bank': PiggyBank,
  'receipt': Receipt, 'landmark': Landmark, 'scale': Scale, 'gavel': Gavel, 'graduation-cap': GraduationCap, 'school': School, 'library': Library, 'microscope': Microscope, 'flask-conical':
  FlaskConical, 'atom': Atom, 'dna': Dna, 'stethoscope': Stethoscope, 'pill': Pill, 'hospital': Hospital, 'heart-pulse': HeartPulse, 'dumbbell': Dumbbell, 'apple': Apple, 'coffee': Coffee, 'utensils':
  Utensils, 'chef-hat': ChefHat, 'pizza': Pizza, 'cake': Cake, 'wine': Wine, 'leaf': Leaf, 'tree-pine': TreePine, 'flower': Flower, 'sprout': Sprout, 'sun': Sun, 'moon': Moon, 'cloud-rain': CloudRain,
  'snowflake': Snowflake, 'umbrella': Umbrella, 'droplet': Droplet, 'mountain': Mountain, 'waves': Waves, 'tent': Tent, 'anchor': Anchor, 'ship': Ship, 'train': Train, 'bus': Bus, 'fuel': Fuel,
  'paw-print': PawPrint, 'cat': Cat, 'dog': Dog, 'bird': Bird, 'fish': Fish, 'baby': Baby, 'gift': Gift, 'party-popper': PartyPopper, 'gamepad-2': Gamepad2, 'puzzle': Puzzle, 'dices': Dices, 'crown':
  Crown, 'gem': Gem, 'diamond': Diamond, 'layers': Layers, 'layout-dashboard': LayoutDashboard, 'layout-grid': LayoutGrid, 'kanban': Kanban, 'table': Table, 'columns-3': Columns3, 'panels-top-left':
  PanelsTopLeft, 'component': Component, 'box': Box, 'boxes': Boxes, 'archive': Archive, 'tag': Tag, 'tags': Tags, 'hash': Hash, 'at-sign': AtSign, 'link': Link, 'paperclip': Paperclip, 'download':
  Download, 'upload': Upload, 'share-2': Share2, 'refresh-cw': RefreshCw, 'recycle': Recycle, 'power': Power, 'plug': Plug, 'battery-full': BatteryFull, 'bot': Bot, 'brain': Brain, 'cpu': Cpu,
  'qr-code': QrCode, 'scan-line': ScanLine, 'printer': Printer, 'newspaper': Newspaper, 'scroll-text': ScrollText, 'handshake': Handshake, 'hand': Hand, 'hand-heart': HandHeart, 'life-buoy': LifeBuoy,
  'circle-help': CircleHelp, 'info': Info, 'triangle-alert': TriangleAlert, 'circle': Circle, 'square': Square, 'triangle': Triangle, 'hexagon': Hexagon, 'plus': Plus, 'check': Check, 'play': Play, 'arrow-right': ArrowRight, 'external-link': ExternalLink,
}
/** Arabic words that find an icon. */
export const PICON_AR: Record<string, string> = {
  'house': 'بيت رئيسية', 'file-text': 'ملف مستند', 'folder': 'فولدر مجلد', 'book': 'كتاب', 'book-open': 'كتاب مفتوح', 'bookmark': 'علامة', 'notebook': 'كشكول', 'clipboard': 'لوحة',
  'list-checks': 'قائمة مهام', 'calendar': 'تقويم موعد', 'clock': 'ساعة وقت', 'target': 'هدف', 'flag': 'علم', 'trophy': 'كاس فوز', 'star': 'نجمة', 'heart': 'قلب', 'user': 'شخص', 'users': 'فريق ناس',
  'briefcase': 'شنطة شغل', 'building': 'مبنى شركة', 'store': 'محل متجر', 'shopping-cart': 'عربية تسوق', 'package': 'طرد شحنة', 'truck': 'شاحنة توصيل', 'plane': 'طيارة سفر', 'car': 'عربية',
  'map': 'خريطة', 'map-pin': 'مكان', 'globe': 'كرة عالم', 'mail': 'إيميل بريد', 'inbox': 'وارد', 'send': 'إرسال', 'message-square': 'رسالة', 'phone': 'تليفون', 'video': 'فيديو', 'mic': 'مايك',
  'camera': 'كاميرا', 'image': 'صورة', 'music': 'موسيقى', 'palette': 'ألوان تصميم', 'pencil': 'قلم', 'lightbulb': 'لمبة فكرة', 'sparkles': 'لمعة ذكاء', 'zap': 'برق سرعة', 'flame': 'نار',
  'rocket': 'صاروخ إطلاق', 'megaphone': 'ميكروفون إعلان حملة', 'bell': 'جرس تنبيه', 'laptop': 'لابتوب', 'smartphone': 'موبايل', 'server': 'سيرفر', 'database': 'داتا قاعدة بيانات', 'cloud': 'سحابة',
  'code': 'كود برمجة', 'bug': 'مشكلة', 'wrench': 'مفتاح صيانة', 'settings': 'إعدادات', 'shield': 'درع أمان', 'lock': 'قفل', 'key': 'مفتاح', 'eye': 'عين', 'search': 'بحث',
  'chart-column': 'رسم بياني تقرير', 'chart-line': 'رسم خط', 'chart-pie': 'رسم دائرة', 'trending-up': 'نمو صاعد', 'trending-down': 'نازل', 'percent': 'نسبة خصم', 'calculator': 'آلة حاسبة',
  'wallet': 'محفظة', 'credit-card': 'بطاقة دفع', 'banknote': 'فلوس', 'coins': 'عملات', 'receipt': 'فاتورة', 'landmark': 'بنك', 'scale': 'ميزان قانون', 'graduation-cap': 'تخرج تعليم', 'school': 'مدرسة',
  'stethoscope': 'دكتور سماعة', 'pill': 'دوا', 'hospital': 'مستشفى', 'dumbbell': 'جيم رياضة', 'apple': 'تفاح', 'coffee': 'قهوة', 'utensils': 'أكل مطعم', 'leaf': 'ورقة شجر', 'sun': 'شمس', 'moon': 'قمر',
  'gift': 'هدية', 'party-popper': 'احتفال', 'puzzle': 'لغز', 'crown': 'تاج', 'gem': 'جوهرة', 'layers': 'طبقات', 'layout-dashboard': 'لوحة متابعة', 'kanban': 'لوحة كانبان', 'table': 'جدول',
  'box': 'صندوق', 'archive': 'أرشيف', 'tag': 'وسم', 'link': 'لينك رابط', 'paperclip': 'مرفق', 'download': 'تنزيل', 'upload': 'رفع', 'bot': 'روبوت', 'brain': 'مخ', 'printer': 'طابعة',
  'newspaper': 'جريدة أخبار', 'handshake': 'اتفاق سلام', 'life-buoy': 'مساعدة دعم', 'info': 'معلومة', 'triangle-alert': 'تحذير',
}
