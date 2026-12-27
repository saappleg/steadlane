package now.steadlane.app.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.translate

internal enum class AddressEndpoint {
    PICKUP,
    DESTINATION,
}

private const val SEARCH_DEBOUNCE_MILLIS = 350L

@Composable
internal fun AddressLookup(
    label: String,
    onSearch: suspend (String) -> List<PlaceSuggestion>,
    resolve: suspend (PlaceSuggestion) -> PlaceSuggestion = { it },
    onSelectionChanged: (PlaceSuggestion?) -> Unit,
    modifier: Modifier = Modifier,
    endpoint: AddressEndpoint? = null,
    initialSelection: PlaceSuggestion? = null,
    selectionRevision: Int = 0,
) {
    val language = LocalAppLanguage.current
    var query by rememberSaveable(label) { mutableStateOf("") }
    var selected by remember(label) { mutableStateOf<PlaceSuggestion?>(null) }
    var suggestions by remember(label) { mutableStateOf<List<PlaceSuggestion>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var autoSearchQuery by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(initialSelection, selectionRevision) {
        if (initialSelection != null && (selected != initialSelection || selectionRevision > 0)) {
            query = initialSelection.label
            selected = initialSelection
            suggestions = emptyList()
            error = null
            autoSearchQuery = null
        }
    }

    fun search() {
        val searchText = query.trim()
        if (searchText.length < 2 || loading) return
        autoSearchQuery = null
        error = null
        loading = true
        scope.launch {
            try {
                val results = onSearch(searchText)
                if (query.trim() != searchText) return@launch
                suggestions = results
                if (results.isEmpty()) error = translate(language, "No matching locations. Add a city or state and search again.", "No hay ubicaciones coincidentes. Agrega una ciudad o estado y busca de nuevo.")
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                if (query.trim() != searchText) return@launch
                error = cause.message ?: translate(language, "Location search is unavailable. Try again.", "La búsqueda de ubicaciones no está disponible. Inténtalo de nuevo.")
                suggestions = emptyList()
            } finally {
                loading = false
            }
        }
    }

    // Search while the user types after a short pause, so they do not need to
    // press Search for every address. The Search button and keyboard action remain.
    LaunchedEffect(autoSearchQuery) {
        val pending = autoSearchQuery ?: return@LaunchedEffect
        if (pending.trim().length < 2) return@LaunchedEffect
        delay(SEARCH_DEBOUNCE_MILLIS)
        // Wait for any in-flight search before running the queued search, so
        // typing during a request does not drop the latest query.
        while (loading && autoSearchQuery == pending) delay(100)
        if (autoSearchQuery == pending && query.trim() == pending.trim()) {
            autoSearchQuery = null
            search()
        }
    }

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = query,
            onValueChange = { value ->
                val next = value.take(160)
                val changed = next != query
                query = next
                selected = null
                suggestions = emptyList()
                error = null
                if (changed) onSelectionChanged(null)
                autoSearchQuery = if (changed && next.trim().length >= 2) next else null
            },
            label = {
                Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (endpoint != null) {
                        Surface(
                            modifier = Modifier.size(10.dp),
                            shape = CircleShape,
                            color = if (endpoint == AddressEndpoint.PICKUP) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
                            border = if (endpoint == AddressEndpoint.DESTINATION) {
                                BorderStroke(1.5.dp, MaterialTheme.colorScheme.primary)
                            } else null,
                        ) {}
                    }
                    Text(label)
                }
            },
            trailingIcon = {
                TextButton(
                    onClick = ::search,
                    modifier = Modifier.heightIn(min = 48.dp).semantics {
                        contentDescription = translate(language, "Search $label locations", "Buscar ubicaciones de $label")
                    },
                    enabled = query.trim().length >= 2 && !loading,
                ) {
                    Text(if (loading) translate(language, "Searching", "Buscando") else translate(language, "Search", "Buscar"))
                }
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { search() }),
        )
        selected?.let { place ->
            Surface(
                color = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.padding(start = 14.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(place.label, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    TextButton(
                        onClick = {
                            autoSearchQuery = null
                            selected = null
                            suggestions = emptyList()
                            onSelectionChanged(null)
                        },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) { Text(translate(language, "Change", "Cambiar")) }
                }
            }
        }
        if (suggestions.isNotEmpty() && selected == null) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .semantics { liveRegion = LiveRegionMode.Polite },
                verticalArrangement = Arrangement.spacedBy(1.dp),
            ) {
                val resultCount = suggestions.size.coerceAtMost(8)
                Text(
                    if (suggestions.first().placeId.startsWith("gp_")) translate(language, "Google Maps · $resultCount results", "Google Maps · $resultCount resultados")
                    else translate(language, "$resultCount results", "$resultCount resultados"),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                suggestions.take(8).forEach { place ->
                    Surface(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics {
                                role = Role.Button
                                contentDescription = translate(language, "Choose ${place.label}", "Elegir ${place.label}")
                            }
                            .clickable(enabled = !loading) {
                                val original = query
                                autoSearchQuery = null
                                loading = true
                                scope.launch {
                                    try {
                                        val result = resolve(place)
                                        if (query != original) return@launch
                                        query = result.label
                                        selected = result
                                        suggestions = emptyList()
                                        error = null
                                        onSelectionChanged(result)
                                    } catch (cause: CancellationException) {
                                        throw cause
                                    } catch (cause: Exception) {
                                        if (query == original) {
                                            error = cause.message ?: translate(language, "Could not resolve this location.", "No se pudo resolver esta ubicación.")
                                        }
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                        color = MaterialTheme.colorScheme.surfaceVariant,
                    ) {
                        Text(
                            place.label,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 13.dp),
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            }
        }
        if (error != null) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    error.orEmpty(),
                    modifier = Modifier
                        .weight(1f)
                        .semantics { liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                )
                if (query.trim().length >= 2) {
                    TextButton(
                        onClick = ::search,
                        enabled = !loading,
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) { Text(if (loading) translate(language, "Searching", "Buscando") else translate(language, "Retry", "Reintentar")) }
                }
            }
        }
    }
}
