/**
 * 具体取货地点。只出现在给顾客的邮件里（订单确认、取货提醒），
 * 网站页面上只写大概区域，不公开门牌号。
 *
 * 换地方了改这里，两张图在 public/brand/ 下，替换同名文件即可（保持 800×700）。
 */
const ADDRESS = "170-7771 Westminster Hwy, Richmond, BC V6X 3Y5";

export const PICKUP_DETAIL = {
  address: ADDRESS,
  mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}`,
  photos: [
    {
      src: "/brand/pickup-aerial.jpg",
      zh: "从 Minoru Blvd 进入停车场，取货点在白框处",
      en: "Enter the lot from Minoru Blvd — pickup is in the white box",
    },
    {
      src: "/brand/pickup-entrance.jpg",
      zh: "取货门口（红框处）",
      en: "The pickup door (red box)",
    },
  ],
};
