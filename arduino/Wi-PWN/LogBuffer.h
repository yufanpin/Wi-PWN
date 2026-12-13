#ifndef LogBuffer_h
#define LogBuffer_h

#include <Arduino.h>

/*
  设备日志环形缓冲区。

  目的：让用户能在浏览器后台（/logs 页面）直接查看设备运行日志，
  不必再插串口。缓冲区是固定大小的字符环，掉电不保留。
  写入是 O(1) 的逐字符追加，不会因为频繁写日志而造成堆碎片。
*/

#define LOG_BUFFER_SIZE 4096   /* 约 4KB，可容纳上百行日志 */
#define LOG_LINE_MAX     220   /* 单行最大长度（超出部分截断） */

class LogBuffer {
  public:
    LogBuffer();

    /* 追加一个字符（自动处理环形覆盖） */
    void push(char c);

    /* 追加一整行（自动补时间戳前缀与换行） */
    void addLine(const char* line);

    /* 追加一整行（String 版本） */
    void addLine(const String& line);

    /* 输出为 JSON：{"lines":["...","..."]}，最早的日志在前 */
    String toJson();

    /* 清空缓冲区 */
    void clear();

    /* 当前已占用字节数 / 估算行数 */
    size_t used();
    int lineCount();

  private:
    char buf[LOG_BUFFER_SIZE];
    int  head;    /* 下一个写入位置 */
    int  used;    /* 已占用字节数 */
};

/* 全局日志缓冲区（整个程序共用一份） */
extern LogBuffer logBuffer;

#endif
