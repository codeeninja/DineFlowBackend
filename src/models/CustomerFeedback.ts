import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface CustomerFeedbackAttributes {
  id: string;
  restaurantId: string;
  customerId: string | null;
  orderId: string | null;
  rating: number;
  comment: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

type CustomerFeedbackCreationAttributes = Optional<
  CustomerFeedbackAttributes,
  'id' | 'customerId' | 'orderId' | 'comment'
>;

export class CustomerFeedback
  extends Model<CustomerFeedbackAttributes, CustomerFeedbackCreationAttributes>
  implements CustomerFeedbackAttributes
{
  declare id: string;
  declare restaurantId: string;
  declare customerId: string | null;
  declare orderId: string | null;
  declare rating: number;
  declare comment: string | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;
}

export function initCustomerFeedbackModel(sequelize: Sequelize): typeof CustomerFeedback {
  CustomerFeedback.init(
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
      customerId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'customer_id',
      },
      orderId: {
        type: DataTypes.UUID,
        allowNull: true,
        field: 'order_id',
      },
      rating: {
        type: DataTypes.INTEGER,
        allowNull: false,
        validate: { min: 1, max: 5 },
      },
      comment: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: 'customer_feedback',
      modelName: 'CustomerFeedback',
      underscored: true,
      timestamps: true,
      indexes: [{ fields: ['restaurant_id'] }, { fields: ['customer_id'] }, { fields: ['order_id'] }],
    },
  );

  return CustomerFeedback;
}
