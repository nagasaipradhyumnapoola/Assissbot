package com.assissbot.app.domain.execution

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Immediately-accessible global STOP for the agent (product spec §24).
 *
 * The floating companion, chat UI, and accessibility surface all call [requestStop].
 * The agent loop checks [isStopRequested] between every step and before every action,
 * so an in-flight task can be cancelled at once. [reset] is called when a new task starts.
 */
@Singleton
class AgentControl @Inject constructor() {
    private val _stopRequested = MutableStateFlow(false)
    val stopRequested: StateFlow<Boolean> = _stopRequested.asStateFlow()

    val isStopRequested: Boolean get() = _stopRequested.value

    fun requestStop() { _stopRequested.value = true }
    fun reset() { _stopRequested.value = false }
}
