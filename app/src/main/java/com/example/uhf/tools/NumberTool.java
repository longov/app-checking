package com.example.uhf.tools;

import java.math.BigDecimal;

/**
 * Lớp tiện ích số
 * @author WuShengjun
 * @date 22/02/2017
 */
public class NumberTool {

	/**
	 * Giá trị double giữ lại số chữ số thập phân chỉ định
	 * @param point Số chữ số thập phân cần giữ
	 * @param val Giá trị cần chuyển đổi
	 * @return
	 */
	public static double getPointDouble(int point, double val) {
		BigDecimal bd = new BigDecimal(val);
		return bd.setScale(point, BigDecimal.ROUND_HALF_UP).doubleValue();
	}

	/**
	 * Giá trị double giữ lại số chữ số thập phân chỉ định
	 * @param point Số chữ số thập phân cần giữ
	 * @param val Giá trị cần chuyển đổi
	 * @return
	 */
	public static double getPointDouble(int point, int val) {
		BigDecimal bd = new BigDecimal(val);
		return bd.setScale(point, BigDecimal.ROUND_HALF_UP).doubleValue();
	}

	/**
	 * Giá trị double giữ lại số chữ số thập phân chỉ định
	 * @param point Số chữ số thập phân cần giữ
	 * @param val Giá trị cần chuyển đổi
	 * @return
	 */
	public static double getPointDouble(int point, long val) {
		BigDecimal bd = new BigDecimal(val);
		return bd.setScale(point, BigDecimal.ROUND_HALF_UP).doubleValue();
	}

	/**
	 * Giá trị double giữ lại số chữ số thập phân chỉ định
	 * @param point Số chữ số thập phân cần giữ
	 * @param val Giá trị cần chuyển đổi
	 * @return
	 */
	public static double getPointDouble(int point, String val) {
		BigDecimal bd = new BigDecimal(val);
		return bd.setScale(point, BigDecimal.ROUND_HALF_UP).doubleValue();
	}

	public static float getPointFloat(int point, float val) {
		BigDecimal b = new BigDecimal(val);
		return b.setScale(point, BigDecimal.ROUND_HALF_UP).floatValue();
	}
}
