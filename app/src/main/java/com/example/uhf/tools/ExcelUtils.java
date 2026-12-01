package com.example.uhf.tools;


import android.util.Log;

import org.apache.poi.xssf.usermodel.XSSFCell;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFRow;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.List;


/**
 * Tạo bởi Administrator ngày 2019-1-23.
 */

public class ExcelUtils {
    private XSSFWorkbook workbook = null;
    private File excelFile = null;
    public static String TAG = "FileUtils";

    public ExcelUtils() {
    }

    // Tạo bảng excel.
    public void createExcel(File file, String[] head) {
//        WritableSheet ws = null;
        excelFile = file;
        if (file.exists()) {
            file.delete();
        }
        workbook = new XSSFWorkbook();  //Tạo workbook
        XSSFSheet sheet = workbook.createSheet("sheet1");   //Tạo worksheet

        XSSFRow xssfRow = sheet.createRow(0);   //Tạo dòng đầu tiên làm tiêu đề bảng
        XSSFCell xssfCell;

        // Chèn dữ liệu vào ô được chỉ định
        for (int i = 0; i < head.length; i++) {
            xssfCell = xssfRow.createCell(i);   //Tạo ô
            xssfCell.setCellValue(head[i]);     //Thiết lập nội dung ô
        }

        //Ghi ra excel bằng luồng đầu ra
        try {
            OutputStream outputStream = new FileOutputStream(excelFile);
            workbook.write(outputStream);
            outputStream.flush();
            outputStream.close();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    //Lưu dữ liệu vào bảng Excel
    public void writeToExcel(String[] args) {
        try {
            XSSFSheet sheet = this.workbook.getSheetAt(0);
            int lastRowNum = sheet.getLastRowNum();
            XSSFRow row = sheet.createRow(lastRowNum + 1);
            for (int j = 0; j < args.length; j++) {
                row.createCell(j).setCellValue(args[j]);
            }
            OutputStream outputStream = new FileOutputStream(excelFile);
            this.workbook.write(outputStream);
            outputStream.flush();
            outputStream.close();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    //Lưu dữ liệu vào bảng Excel
    public void writeToExcel(List<String[]> listData) {
        if (listData == null || listData.size() == 0) return;

        Log.i(TAG, "writeToExcel:" + listData.size());
        try {
            XSSFCellStyle cs = this.workbook.createCellStyle();
            cs.setWrapText(true);   //Cho phép xuống dòng bằng \r\n
            XSSFSheet sheet = this.workbook.getSheetAt(0);
            sheet.setColumnWidth(0, 256 * 40 + 184);    // Thiết lập độ rộng cột là 40
            for (int i = 0; i < listData.size(); i++) {
                XSSFRow row = sheet.createRow(i + 1);   //Thêm dữ liệu sau số dòng hiện có, hiện chỉ có dòng tiêu đề nên +1
                String[] args = listData.get(i);
                for (int j = 0; j < args.length; j++) {
                    XSSFCell cell = row.createCell(j);
                    cell.setCellStyle(cs);
                    cell.setCellValue(args[j]);
                }
            }
            OutputStream outputStream = new FileOutputStream(excelFile);
            workbook.write(outputStream);
            outputStream.flush();
            outputStream.close();

//            Workbook oldWwb = Workbook.getWorkbook(excelFile);
//            this.workbook = Workbook.createWorkbook(excelFile, oldWwb);
//            WritableSheet ws = this.workbook.getSheet(0);
//            // Số dòng hiện tại
//            int row = ws.getRows();
//            for (int s = 0; s < listData.size(); s++) {
//                String[] args = listData.get(s);
//                for (int k = 0; k < args.length; k++) {
//                    Label lab1 = new Label(k, row, args[k]);
//                    ws.addCell(lab1);
//                }
//                ++row;
//            }
//            // Ghi từ bộ nhớ vào file, chỉ flush được một lần.
//            this.workbook.write();
//            this.workbook.close();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

//    /**
//     * Xuất dữ liệu excel
//     *
//     * @param excelFile file
//     * @return data
//     */
//    public List<UPCItem> readExcel(File excelFile) {
//        List<UPCItem> upcImportList = new ArrayList<>();
//        try {
//            Workbook oldWwb = Workbook.getWorkbook(excelFile);
//            Sheet ws = oldWwb.getSheet(0);
//            // Tổng số dòng
//            int row = ws.getRows();
//            for (int k = 1; k < row; k++) {
//                UPCItem upcItem = new UPCItem(ws.getCell(0, k).getContents(), ws.getCell(1, k).getContents(), ws.getCell(2, k).getContents());
//                upcImportList.add(upcItem);
//                Log.e(TAG, upcImportList.toString());
//            }
//            oldWwb.close();
//        } catch (Exception e) {
//            Log.e(TAG, e.toString());
//        }
//        return upcImportList;
//    }


}
