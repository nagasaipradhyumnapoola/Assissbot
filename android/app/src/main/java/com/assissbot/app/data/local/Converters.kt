package com.assissbot.app.data.local

import androidx.room.TypeConverter
import com.assissbot.app.data.model.MessageRole

class Converters {
    @TypeConverter
    fun fromRole(role: MessageRole): String = role.name

    @TypeConverter
    fun toRole(value: String): MessageRole = MessageRole.valueOf(value)
}
