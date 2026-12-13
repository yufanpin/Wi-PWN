#include "LogBuffer.h"

LogBuffer logBuffer;

LogBuffer::LogBuffer() {
  head = 0;
  used = 0;
}

void LogBuffer::push(char c) {
  buf[head] = c;
  head++;
  if (head >= LOG_BUFFER_SIZE) head = 0;
  if (used < LOG_BUFFER_SIZE) used++;
}

void LogBuffer::addLine(const char* line) {
  if (line == NULL) return;

  /* 带运行时间的行首，方便在浏览器里定位问题发生在哪一刻 */
  unsigned long ms = millis();
  char ts[24];
  snprintf(ts, sizeof(ts), "[%lu.%02lus] ", (unsigned long)(ms / 1000), (unsigned long)((ms % 1000) / 10));

  for (const char* p = ts; *p != '\0'; p++) push(*p);
  for (const char* p = line; *p != '\0'; p++) {
    if (*p == '\r') continue;
    push(*p);
  }
  push('\n');
}

void LogBuffer::addLine(const String& line) {
  addLine(line.c_str());
}

void LogBuffer::clear() {
  head = 0;
  used = 0;
}

size_t LogBuffer::used() {
  return (size_t)used;
}

int LogBuffer::lineCount() {
  int n = 0;
  for (int i = 0; i < used; i++) {
    int idx = (head - used + i + LOG_BUFFER_SIZE * 2) % LOG_BUFFER_SIZE;
    if (buf[idx] == '\n') n++;
  }
  return n;
}

static String escapeJson(const char* s, int len) {
  String r = "";
  r.reserve(len + 8);
  for (int i = 0; i < len; i++) {
    char c = s[i];
    if (c == '"' || c == '\\') {
      r += '\\';
      r += c;
    } else if (c == '\t') {
      r += "\\t";
    } else if ((unsigned char)c < 0x20) {
      r += ' ';
    } else {
      r += c;
    }
  }
  return r;
}

String LogBuffer::toJson() {
  String out = "{\"lines\":[";
  out.reserve(used + 64);

  int start = (head - used + LOG_BUFFER_SIZE * 2) % LOG_BUFFER_SIZE;
  bool wrapped = (used >= LOG_BUFFER_SIZE);
  bool first = true;
  bool skipping = wrapped;   /* 缓冲区写满时，第一行多半是被截断的半行，跳过 */

  int lineStart = start;
  for (int i = 0; i <= used; i++) {
    char c = (i == used) ? '\n' : buf[(start + i) % LOG_BUFFER_SIZE];
    if (c == '\n') {
      int len = ((start + i) % LOG_BUFFER_SIZE) - lineStart;
      if (len < 0) len += LOG_BUFFER_SIZE;
      if (skipping) {
        skipping = false;
      } else if (len > 0) {
        /* 取出该行的字符（可能跨越环形尾部） */
        char tmp[LOG_LINE_MAX + 8];
        if (len > (int)sizeof(tmp)) len = sizeof(tmp);
        for (int k = 0; k < len; k++) tmp[k] = buf[(lineStart + k) % LOG_BUFFER_SIZE];
        tmp[len] = '\0';
        if (!first) out += ",";
        out += "\"" + escapeJson(tmp, len) + "\"";
        first = false;
      }
      lineStart = (start + i + 1) % LOG_BUFFER_SIZE;
    }
  }

  out += "]}";
  return out;
}
