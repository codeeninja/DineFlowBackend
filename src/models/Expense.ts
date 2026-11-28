import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export const EXPENSE_CATEGORIES = [
  'rent',
  'electricity',
  'water',
  'maintenance',
  'salary',
  'marketing',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface ExpenseAttributes {
  id: string;
  restaurantId: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  paidTo: string | null;
  expenseDate: string;
  description: string | null;
  addedByUserId: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type ExpenseCreationAttributes = Optional<ExpenseAttributes, 'id' | 'paidTo' | 'description' | 'addedByUserId'>;

export class Expense extends Model<ExpenseAttributes, ExpenseCreationAttributes> implements ExpenseAttributes {
  declare id: string;
  declare restaurantId: string;
  declare title: string;
  declare category: ExpenseCategory;
  declare amount: number;
  declare paidTo: string | null;
  declare expenseDate: string;
  declare description: string | null;
  declare addedByUserId: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initExpenseModel(sequelize: Sequelize): typeof Expense {
  Expense.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      restaurantId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'restaurant_id',
      },
      title: {
        type: DataTypes.STRING(200),
        allowNull: false,
      },
      category: {
        type: DataTypes.ENUM(...EXPENSE_CATEGORIES),
        allowNull: false,
      },
      amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        get(this: Expense) {
          const raw = this.getDataValue('amount');
          return raw === null || raw === undefined ? raw : Number(raw);
        },
      },
      paidTo: {
        type: DataTypes.STRING(150),
        allowNull: true,
        field: 'paid_to',
      },
      expenseDate: {
        type: DataTypes.DATEONLY,
        allowNull: false,
        field: 'expense_date',
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      addedByUserId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'added_by_user_id',
      },
    },
    {
      sequelize,
      tableName: 'expenses',
      modelName: 'Expense',
      underscored: true,
      timestamps: true,
    },
  );

  return Expense;
}
