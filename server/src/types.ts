export type Product = {
  _id: string;
  title: string;
  description: string;
  category: string;
  type: string;
  price: number;
  width: number;
  height: number;
  depth: number;
};

export interface InferredAttrs {
  category?: string;
  type?: string;
  priceBand?: string;
  widthCm?: number | null;
  depthCm?: number | null;
  heightCm?: number | null;
  description?: string;
}
