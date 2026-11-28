import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const DISCOUNT_TYPES = ['amount', 'percentage'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export interface GstBreakdownLine {
  gstRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
}

export interface InvoiceAttributes {
  id: string;
  orderId: string;
  restaurantId: string;
  invoiceNumber: string;
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  discountType: DiscountType | null;
  discountValue: number | null;
  totalAmount: number;
  gstBreakdown: GstBreakdownLine[];
  issuedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

type InvoiceCreationAttributes = Optional<
  InvoiceAttributes,
  'id' | 'discountAmount' | 'discountType' | 'discountValue' | 'gstBreakdown' | 'issuedAt'
>;

export class Invoice extends Model<InvoiceAttributes, InvoiceCreationAttributes> implements InvoiceAttributes {
  declare id: string;
  declare orderId: string;
  declare restaurantId: string;
  declare invoiceNumber: string;
  declare subtotal: number;
  declare taxAmount: number;
  declare discountAmount: number;
  declare discountType: DiscountType | null;
  declare discountValue: number | null;
  declare totalAmount: number;
  declare gstBreakdown: GstBreakdownLine[];
  declare issuedAt: Date;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

function decimalGetter(field: string) {
  return function (this: Invoice) {
    const raw = this.getDataValue(field as keyof InvoiceAttributes);
    return raw === null || raw === undefined ? raw : Number(raw);
  };
}

export function initInvoiceModel(sequelize: Sequelize): typeof Invoice {
  Invoice.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      orderId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'order_id',
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'restaurant_id',
      },
      invoiceNumber: {
        type: DataTypes.STRING(20),
        allowNull: false,
        field: 'invoice_number',
      },
      subtotal: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        get: decimalGetter('subtotal'),
      },
      taxAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'tax_amount',
        get: decimalGetter('taxAmount'),
      },
      discountAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
        field: 'discount_amount',
        get: decimalGetter('discountAmount'),
      },
      discountType: {
        type: DataTypes.ENUM(...DISCOUNT_TYPES),
        allowNull: true,
        field: 'discount_type',
      },
      discountValue: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true,
        field: 'discount_value',
        get: decimalGetter('discountValue'),
      },
      totalAmount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        field: 'total_amount',
        get: decimalGetter('totalAmount'),
      },
      gstBreakdown: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
        field: 'gst_breakdown',
      },
      issuedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
        field: 'issued_at',
      },
    },
    {
      sequelize,
      tableName: 'invoices',
      modelName: 'Invoice',
      underscored: true,
      timestamps: true,
      indexes: [{ unique: true, fields: ['restaurant_id', 'invoice_number'] }],
    },
  );

  return Invoice;
}
