export type AdminCategoryRow = {
  id: string; name: string; slug: string; parentId: string | null; parentName: string | null; imageUrl: string | null; isActive: boolean; sortOrder: number;
  activeProducts: number; visible: boolean; hiddenReason: string | null;
};
